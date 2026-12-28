# Setting up RATHA on a new Windows laptop

Three parts work together:

| Part | Language | What it is |
|---|---|---|
| Backend | C# (ASP.NET Core 8) | Fleet simulator, AI models, REST + WebSocket API. Everything else connects to it |
| Unity app | C# (Unity 6) | Desktop app: fleet in 3D, digital twin, diagnosis, maintenance bay |
| Web app | JavaScript (Three.js, WebXR) | Same features in the browser, plus phone AR |

## 1. Install (once)

| Tool | Version | Needed for |
|---|---|---|
| [Git](https://git-scm.com/download/win) | any | getting the code |
| [Node.js](https://nodejs.org) | LTS: 20.19 or newer, or 22.12 or newer | building the web app |
| [.NET SDK](https://dotnet.microsoft.com/download/dotnet/8.0) | 8 (a newer one alone is not enough) | the backend (not needed if Unity 6 is installed: the backend uses the .NET inside Unity) |
| [Unity Hub](https://unity.com/download) + Unity **6000.6.10f1** (exactly this version) with **Windows Build Support (Mono)** | | only to open, change or rebuild the Unity app. Sign in to Unity Hub with a free Unity account and accept the free Personal licence, or the editor closes at once |

## Quickest way

After installing Git, Node.js and the .NET SDK (step 1):

```powershell
git clone https://github.com/shaswatk45/Ratha.git
cd Ratha
```

Download `RATHA-Unity-Windows.zip` from the [Releases page](https://github.com/shaswatk45/Ratha/releases/latest) and unzip it into a folder named `RATHA-Unity-Windows` inside `Ratha`. Then double-click **`start.bat`**. The first start needs internet and takes a few minutes; later starts take seconds and work offline. **Do one full start the day before the demo.**

Press **F5** in the Unity app for the guided demo, then Space for each scene.

The rest of this page does the same by hand.

## 2. Get the code and start the backend

Use a folder **outside OneDrive** (for example `C:\dev`).

```powershell
git clone https://github.com/shaswatk45/Ratha.git
cd Ratha
npm.cmd install
npm.cmd run build
npm.cmd run backend
```

When it prints the addresses, check it at **http://localhost:5173/backend**, a live status page of the C# server. The web app is at http://localhost:5173.
For the phone: set the Wi-Fi to **Private** (*Settings > Network & internet > Wi-Fi > properties of the network*; Windows 11 makes a new Wi-Fi *Public*), and when Windows Firewall asks about `dotnet.exe` or Node.js, allow **Private networks**.

## 3. Run the Unity app

**Quickest:** download `RATHA-Unity-Windows.zip` from the [Releases page](https://github.com/shaswatk45/Ratha/releases), unzip it anywhere and run `RATHA.exe` while the backend is running.

**Or build it yourself** (after changing something):

```powershell
powershell -ExecutionPolicy Bypass -File unity\build.ps1
& "$env:USERPROFILE\RathaUnity\Build\RATHA.exe"
```

**Or work in the Unity editor:** in Unity Hub choose *Add → Add project from disk*, pick the `unity` folder and open it. The command base appears in the Scene and Game views before you press Play; select a vehicle and move its turret, gun and hatch with the sliders in the Inspector (*RATHA → Preview* shows one vehicle with every part in the Hierarchy instead). *RATHA → Live data* shows live AI results from the backend in an editor window. Press Play to run the app, with the backend running. The menu *RATHA → Build Windows app* makes the exe.

### Options

| Command line | Effect |
|---|---|
| `-server http://192.168.1.20:5173` | backend on another computer (default `http://localhost:5173`) |
| `-quality high` / `-quality standard` | graphics level. By default a dedicated graphics card gets **high**: 8× anti-aliasing, 4-cascade shadows, and the frame rate matched to the screen (144 Hz panels included) |
| `-present` | start in presenter mode (also F5) |
| `-page fleet` | open another page first: `fleet`, `twin`, `diagnose` or `bay` |
| `-screen-fullscreen 1` | full screen |
| `-tour C:\temp\check` | self-test: drives, fires and flies on the base, screenshots of every page, clicks through a procedure, checks every part can be clicked; writes `report.txt` and exits with code 0 when all pass |

Command base (first page): W A S D or arrows to move, Shift to run, drag to look round, **E** to use something or get in, **E or Esc to get out at any moment**. Tank: drag the mouse to aim (after F the mouse aims directly), Space or click fires, C changes the view. Helicopter: Space climbs, Shift descends, W flies ahead, T switches between flying yourself and the guided tour. F full view, H headset view, N night.

Other pages: drag to turn the view, mouse wheel to zoom, click a part to select it. In the maintenance bay: W A S D to walk, *Go to part* walks to the current step, *Headset view* splits the picture for a phone viewer (gaze at a part to select it, Esc to leave).

## 4. Check that everything works

```powershell
npm.cmd test               # JavaScript AI: 11 checks
npm.cmd run backend:test   # C# AI and simulator against the JavaScript version: 8,377 values
```

## Phone (Android, AR)

The phone uses the web app over **https://\<laptop-ip\>:5443** (shown by the backend and on its status page). Accept the certificate warning once. WebXR needs Chrome and Google Play Services for AR.

**VR headset for a phone** (Cardboard, VR Box, IRUSU): open `http://localhost:5173/vr` on the laptop, scan the code, press *Enter VR*, put the phone in. The remote's stick walks, its trigger uses what the dot is on, another button or looking down opens the menu. The menu's pin fixes it in the room and its minus puts it away; hold the trigger on the line under it to move it and on its corner to resize it. If the stick does nothing, switch the remote to its cursor mode (hold **@** and press **A**, **B**, **C** or **D** until a cursor shows), or hold the trigger to walk.

**AR in the same headset** (its front cover must come off): open `http://localhost:5173/ar`, scan the code, take the cover off, press *Enter AR*, allow the camera, put the phone in. Look at the floor until an orange ring shows and press the trigger: the vehicle stands in your room. Click it, look where it should go, click again: it stands there. The two round handles on the floor turn and resize it the same way; two quick clicks use the hatch, turret, gun or engine deck. On the bar above it, the arrows show other vehicles (helicopter, jet, truck, drone and more), *Take apart* spreads out all parts, *Put together* makes it whole again and *X-ray* shows the inside; click a part and it comes to you. The phone needs an up-to-date Chrome and Google Play Services for AR.

**The laptop shows what the headset sees:** open `http://localhost:5173/#/live` on the laptop while the phone is in VR or AR.

## Windows blocks the backend or the Unity app

*"An Application Control policy has blocked this file"* or **0x800711C7** comes from Windows 11's **Smart App Control**. It refuses programs that are neither signed nor known to Microsoft, and a C# server that was compiled on the laptop a minute ago is always both. Windows has no "allow this one file", and a certificate you make yourself does not count. What works:

1. **Do nothing.** `start.bat` notices it and starts the **Node.js backend** instead: same simulator, same AI, same addresses, and the web app, the phone and the Unity app all work with it. `start.bat -Node` goes there directly.
2. **Show the C# backend from a second laptop** where it runs. There: `npm.cmd run backend`. Here, on the same Wi-Fi, with that laptop's address:
   ```powershell
   .\start.bat -Server http://192.168.1.20:5173
   ```
   This opens the C# status page and the Unity app here, connected to the C# backend there.
3. **If `RATHA.exe` itself is blocked**, run the Unity app on the second laptop, or use the web app here: it has the same base, vehicles and diagnosis.
4. **Turning Smart App Control off** is up to the owner of the laptop: *Settings > Privacy & security > Windows Security > App & browser control > Smart App Control settings*. Windows then no longer stops unknown programs, for the whole laptop, not only for RATHA. Microsoft's [FAQ](https://support.microsoft.com/en-us/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003) says that recent updates let you turn it on again, but another Microsoft page calls it a one-way step, so do not count on it. If that page shows it is off already, a company or college manages the laptop: ask them.

## Common problems

| Problem | Fix |
|---|---|
| `npm.ps1 cannot be loaded because running scripts is disabled` | Write `npm.cmd` instead of `npm` |
| `0x800711C7`, *An Application Control policy has blocked this file* | See the section above |
| `Port 5173 is already in use` | A backend is already running. Use it, or close the other window |
| *Live view* says *No headset is on* | Enter VR or AR on the phone, not only open the page. In AR, *Menu > More > Live view* must be on |
| Unity app says *Waiting for backend* | Start the backend first, or pass `-server` with the right address |
| Phone cannot connect | Same Wi-Fi as the laptop; the Wi-Fi set to *Private*; `.NET Host` (C# backend) or *Node.js* (Node backend) allowed through Windows Firewall on private networks. College Wi-Fi often keeps devices apart: use the phone's hotspot |
| The Unity editor closes right after starting, *No valid Unity Editor license found* | Open Unity Hub, sign in, and check that its *Licenses* page lists a *Personal* licence (*Add* gets a free one). Keep the Hub open while using the editor |
| `unity\build.ps1` cannot find Unity | Install Unity 6000.6.10f1 with Windows Build Support from Unity Hub, or pass `-Unity "D:\path\to\Unity.exe"` |
