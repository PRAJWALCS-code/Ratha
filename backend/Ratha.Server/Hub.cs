using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text.Json;
using System.Threading.Channels;
using Ratha.Core;

namespace Ratha.Server;

/// <summary>
/// WebSocket hub: live fleet feed, alerts, presence, laptop-to-phone casting, trainee progress and the live view of a headset.
/// Every message is a JSON object with a `type`, except the pictures of the live view, which are binary.
/// </summary>
public sealed class Hub
{
    private const int MaxMessageBytes = 1 << 20;
    /// <summary>Picture bytes waiting for one screen. Above this it skips to the next complete picture instead of falling behind.</summary>
    private const int TooSlow = 400_000;

    private readonly record struct Outgoing(byte[] Data, bool Picture = false);

    /// <summary>What a headset shows: the VR base or AR, and the vehicle.</summary>
    private sealed record Shown(string Kind, string Title);

    private sealed class Client
    {
        public readonly string Id;
        public readonly long Since = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        public readonly ConcurrentDictionary<string, bool> Topics = new() { ["fleet"] = true };
        public string Role = "console", Name = "Unknown", Device = "desktop", Page = "";
        // Live view: what this headset shows, or which headset this screen watches.
        public volatile Shown? View;
        public volatile string? Watch;
        public volatile bool Skip;
        /// <summary>It skipped because its network was full: it needs a complete picture as soon as it can take one again.</summary>
        public volatile bool Late;
        /// <summary>This screen cannot show video, only single pictures.</summary>
        public volatile bool Plain;
        private int _waiting;
        public int Waiting => Volatile.Read(ref _waiting);
        // Outgoing queue. A client that cannot keep up loses its oldest messages instead of slowing everyone down.
        public readonly Channel<Outgoing> Outbox;

        public Client(string id)
        {
            Id = id;
            Outbox = Channel.CreateBounded<Outgoing>(
                new BoundedChannelOptions(256) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true }, Done);
        }

        public void Post(Outgoing o)
        {
            if (o.Picture) Interlocked.Add(ref _waiting, o.Data.Length);
            if (!Outbox.Writer.TryWrite(o)) Done(o);
        }

        /// <summary>The message has been sent or dropped.</summary>
        public void Done(Outgoing o) { if (o.Picture) Interlocked.Add(ref _waiting, -o.Data.Length); }
    }

    private readonly ConcurrentDictionary<string, Client> _clients = new();
    private int _seq;

    private static byte[] Encode(object msg) => JsonSerializer.SerializeToUtf8Bytes(msg, Json.Options);

    /// <summary>Sends to every client, or only to those subscribed to `topic`.</summary>
    public void Broadcast(object msg, string? topic = null) =>
        SendWhere(msg, c => topic == null || c.Topics.ContainsKey(topic));

    private void SendWhere(object msg, Func<Client, bool> filter)
    {
        var targets = _clients.Values.Where(filter).ToArray();
        if (targets.Length == 0) return;
        var data = Encode(msg);
        foreach (var c in targets) c.Post(new(data));
    }

    // ---------- live view: the headset sends pictures only while somebody watches ----------
    private object[] Views() =>
        [.. _clients.Values.Select(c => (c, v: c.View)).Where(x => x.v != null).Select(x => new { id = x.c.Id, name = x.c.Name, kind = x.v!.Kind, title = x.v.Title })];
    private void TellViews() => Broadcast(new { type = "views", list = Views() }, "views");

    private void TellWatched(string? id)
    {
        if (id != null && _clients.TryGetValue(id, out var c) && c.View != null)
        {
            var by = _clients.Values.Where(t => t.Watch == id).ToArray();
            c.Post(new(Encode(new { type = "watched", n = by.Length, plain = by.Any(t => t.Plain) })));
        }
    }

    /// <summary>Passes one picture on. The lowest bit of the first byte says that it can be shown without the ones before it.</summary>
    private void Relay(Client from, byte[] data)
    {
        if (from.View == null || data.Length < 2) return;
        var whole = (data[0] & 1) == 1;
        foreach (var c in _clients.Values)
        {
            if (c.Watch != from.Id) continue;
            if (c.Waiting > TooSlow) { c.Skip = c.Late = true; continue; }
            if (c.Skip && !whole)
            {
                if (c.Late) { c.Late = false; TellWatched(from.Id); }
                continue;
            }
            c.Skip = c.Late = false;
            c.Post(new(data, true));
        }
    }

    public object[] Presence() =>
        [.. _clients.Values.OrderBy(c => c.Since).Select(c => new { c.Id, c.Role, c.Name, c.Device, c.Page, c.Since })];

    private void BroadcastPresence() => Broadcast(new { type = "presence", list = Presence() });

    /// <summary>Runs one connection until it closes. `welcome` builds the first message, given the client id.</summary>
    public async Task Serve(WebSocket ws, Func<string, object> welcome, CancellationToken stop)
    {
        var c = new Client("D" + Interlocked.Increment(ref _seq));
        c.Post(new(Encode(welcome(c.Id))));
        _clients[c.Id] = c;
        BroadcastPresence();
        var sender = SendLoop(ws, c, stop);
        try { await ReceiveLoop(ws, c, stop); }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException) { /* connection dropped */ }
        finally
        {
            _clients.TryRemove(c.Id, out _);
            c.Outbox.Writer.Complete();
            await sender;
            BroadcastPresence();
            if (c.View != null) TellViews();
            TellWatched(c.Watch);
        }
    }

    private static async Task SendLoop(WebSocket ws, Client c, CancellationToken stop)
    {
        try
        {
            await foreach (var o in c.Outbox.Reader.ReadAllAsync(stop))
            {
                await ws.SendAsync(o.Data, o.Picture ? WebSocketMessageType.Binary : WebSocketMessageType.Text, true, stop);
                c.Done(o);
            }
            if (ws.State == WebSocketState.CloseReceived) await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, stop);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException) { /* connection dropped */ }
    }

    private async Task ReceiveLoop(WebSocket ws, Client c, CancellationToken stop)
    {
        var chunk = new byte[16 * 1024];
        using var message = new MemoryStream();
        while (true)
        {
            message.SetLength(0);
            WebSocketReceiveResult r;
            do
            {
                r = await ws.ReceiveAsync(chunk, stop);
                if (r.MessageType == WebSocketMessageType.Close || message.Length + r.Count > MaxMessageBytes) return;
                message.Write(chunk, 0, r.Count);
            } while (!r.EndOfMessage);
            if (r.MessageType == WebSocketMessageType.Binary) { Relay(c, message.ToArray()); continue; }

            try
            {
                using var doc = JsonDocument.Parse(message.ToArray());
                if (doc.RootElement.ValueKind == JsonValueKind.Object) Handle(c, doc.RootElement);
            }
            catch (JsonException) { /* ignore malformed messages */ }
        }
    }

    private static string? Str(JsonElement m, string key) =>
        m.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    private static JsonElement? Any(JsonElement m, string key) => m.TryGetProperty(key, out var v) ? v : null;
    private static string Cut(string s, int max) => s.Length <= max ? s : s[..max];

    private void Handle(Client c, JsonElement m)
    {
        switch (Str(m, "type"))
        {
            case "hello":
                c.Role = Str(m, "role") ?? c.Role;
                c.Name = Cut(Str(m, "name") ?? c.Name, 40);
                c.Device = Str(m, "device") ?? c.Device;
                BroadcastPresence();
                if (c.View != null) TellViews();
                break;
            case "page":
                c.Page = Str(m, "page") ?? "";
                BroadcastPresence();
                break;
            case "sub" when Str(m, "topic") is { } topic:
                if (Any(m, "on") is { ValueKind: JsonValueKind.True }) c.Topics[topic] = true; else c.Topics.TryRemove(topic, out _);
                if (topic == "views" && c.Topics.ContainsKey(topic)) c.Post(new(Encode(new { type = "views", list = Views() })));
                break;
            case "view":      // headset: I can be watched, or not any more
                c.View = Any(m, "view") is { ValueKind: JsonValueKind.Object } v
                    ? new Shown(Str(v, "kind") ?? "", Cut(Str(v, "title") ?? "", 60)) : null;
                TellViews();
                TellWatched(c.Id);
                break;
            case "watch":     // screen: show me this headset, or none; the headset answers with a complete picture
                var old = c.Watch;
                c.Skip = true;
                c.Plain = Any(m, "plain") is { ValueKind: JsonValueKind.True };
                c.Watch = Str(m, "id");
                if (old != c.Watch) TellWatched(old);
                TellWatched(c.Watch);
                break;
            case "cast":      // laptop → phones: open a vehicle, procedure or step in AR
                var to = Str(m, "to");
                SendWhere(new { type = "cast", from = c.Id, fromName = c.Name, payload = Any(m, "payload") },
                    t => to != null ? t.Id == to : t.Device == "phone" || t.Role == "ar");
                break;
            case "message":   // instructor broadcast
                Broadcast(new { type = "message", from = c.Name, text = Cut(Str(m, "text") ?? "", 280), level = Str(m, "level") ?? "info" });
                break;
            case "motion":    // phone accelerometer batch → vibration lab
                Broadcast(new { type = "motion", from = c.Id, name = c.Name, rate = Any(m, "rate"), samples = Any(m, "samples"), t = Any(m, "t") }, "motion");
                break;
            case "progress" when Any(m, "data") is { ValueKind: JsonValueKind.Object } data:   // live trainee progress → instructor
                var msg = data.EnumerateObject().ToDictionary(p => p.Name, p => (object)p.Value);
                msg["type"] = "progress"; msg["from"] = c.Id; msg.TryAdd("name", c.Name);
                Broadcast(msg, "progress");
                break;
        }
    }
}
