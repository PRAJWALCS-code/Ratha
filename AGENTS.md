When I say "start my proj", do all of this without asking me questions:
1. If http://localhost:5173/api/info does not answer, run in C:\dev\Ratha: .\start.bat -Node
   It starts the backend, the status page and the Unity app. Wait until it prints "Ready". Keep the "RATHA Node backend" window open.
   If it does answer, only start RATHA-Unity-Windows\RATHA.exe with: -server http://localhost:5173 (unless it is already open).
2. Open these in Chrome, each in its own tab:
   http://localhost:5173          web app
   http://localhost:5173/vr       QR code for the VR headset
   http://localhost:5173/ar       QR code for the AR headset
   http://localhost:5173/#/live   live view of what the headset sees
3. Check that the backend answers and RATHA.exe is running. Then give me the phone, VR and AR addresses, and say what works and what does not.
When I say "stop my proj", close RATHA.exe and the "RATHA Node backend" window only.
Never build or run the C# backend here, change the project's code, or change Windows security settings. If Windows blocks RATHA.exe, show me the exact message and continue with the web app.
