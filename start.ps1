# Starts RATHA for a demo: checks the tools, builds what is missing, opens the backend, its status page and the Unity app.
#   start.bat              normal start
#   start.bat -Present     the Unity app starts in presenter mode
#   start.bat -Check       only checks that this computer has what is needed
#   start.bat -Node        uses the Node.js backend. Also happens by itself when the C# one cannot run here
#   start.bat -Server http://192.168.1.20:5173    uses the backend of another laptop on the same network
param([switch]$Present, [switch]$Check, [switch]$Node, [string]$Server)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$release = 'https://github.com/shaswatk45/Ratha/releases/latest'
function Write-Step($text) { Write-Host "`n== $text" -ForegroundColor DarkYellow }
function Stop-WithHelp($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }
function Get-Status($url) { try { Invoke-RestMethod "$url/api/info" -TimeoutSec 3 } catch { $null } }
function Start-Backend($title, $command) {
    Start-Process powershell -WorkingDirectory $PSScriptRoot -ArgumentList '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "`$Host.UI.RawUI.WindowTitle = '$title'; $command"
}
function Open-Unity($url) {
    if (-not $app) { return }
    $options = @('-server', $url)
    if ($Present) { $options += '-present' }
    try { Start-Process $app -ArgumentList $options }
    catch {
        Write-Host "Windows did not start the Unity app: $($_.Exception.Message)" -ForegroundColor Yellow
        Write-Host "The web app has the same vehicles, diagnosis and base: $url  (more in SETUP.md, 'Windows blocks the backend or the Unity app')" -ForegroundColor Yellow
        Start-Process $url
    }
}

# the Unity app: built on this computer, or the download unzipped into the project folder; the newest one counts
$app = @("$env:USERPROFILE\RathaUnity\Build\RATHA.exe", "$PSScriptRoot\unity\Build\RATHA.exe", "$PSScriptRoot\RATHA-Unity-Windows\RATHA.exe", "$PSScriptRoot\RATHA.exe") | Where-Object { Test-Path $_ } |
    Sort-Object { (Get-Item $_).LastWriteTime } | Select-Object -Last 1

if ($Server) {   # everything runs on the other laptop, this one only shows it
    $Server = $Server.TrimEnd('/')
    if ($Server -notmatch '^http') { $Server = "http://$Server" }
    if ($Server -notmatch ':\d+$') { $Server += ':5173' }
    Write-Step "Looking for the backend at $Server"
    $info = Get-Status $Server
    if (-not $info) { Stop-WithHelp "No backend answers at $Server. Is it running there, are both laptops on the same Wi-Fi, and does the firewall of that laptop allow it (SETUP.md, 'Phone cannot connect')?" }
    Write-Host "Backend: $($info.backend)" -ForegroundColor Green
    Start-Process "$Server/backend"
    Open-Unity $Server
    Write-Host "`
Ready. Web app: $Server   Phone: $($info.phoneUrl)"
    exit 0
}

Write-Step 'Checking tools'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-WithHelp 'Node.js is missing. Install the LTS version from https://nodejs.org, then run start.bat again.' }
$nodeVersion = (node --version).TrimStart('v')
$v = [version]($nodeVersion -replace '-.*$', '')
if (-not (($v.Major -eq 20 -and $v.Minor -ge 19) -or ($v.Major -eq 22 -and $v.Minor -ge 12) -or $v.Major -gt 22)) { Stop-WithHelp "Node.js $nodeVersion is too old for the build tool. Install the LTS version from https://nodejs.org (20.19 or newer, or 22.12 or newer), then run start.bat again." }
Write-Host "Node.js $nodeVersion"
$sdk = $null
if (Get-Command dotnet -ErrorAction SilentlyContinue) { $sdk = dotnet --list-sdks | Where-Object { [int]($_.Split('.')[0]) -eq 8 } | Select-Object -Last 1 }
if (-not $sdk) { $sdk = Get-ChildItem "$env:ProgramFiles\Unity\Hub\Editor\*\Editor\Data\DotNetSdk\dotnet.exe" -ErrorAction SilentlyContinue | Select-Object -Last 1 -ExpandProperty FullName }
if ($sdk) { Write-Host ".NET SDK $sdk" }
else {
    Write-Host 'The .NET 8 SDK is missing, so the C# backend cannot run and the Node.js backend is used. For C#: https://dotnet.microsoft.com/download/dotnet/8.0' -ForegroundColor Yellow
    $Node = $true
}
# Smart App Control: 1 = on. It refuses unsigned programs it does not know, such as a C# server that was compiled a minute ago.
$guard = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState -eq 1
if ($guard) { Write-Host 'Smart App Control is on: Windows may block the C# backend and the Unity app, which are not signed. The Node.js backend then takes over by itself.' -ForegroundColor Yellow }
if ($app) { Write-Host "Unity app $app" } else { Write-Host "Unity app not found. Download RATHA-Unity-Windows.zip from $release and unzip it into $PSScriptRoot\RATHA-Unity-Windows (or run unity\build.ps1)." -ForegroundColor Yellow }
if ($Check) { exit 0 }

# npm writes .package-lock.json last, so an installation that was cut off is done again; so is one made with a Node.js too old for the build tool
if (-not ((Test-Path 'node_modules\vite') -and (Test-Path 'node_modules\.package-lock.json') -and (Test-Path 'node_modules\@rolldown\binding-*'))) {
    Write-Step 'Installing web packages (first run only)'
    npm install --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'npm install failed. Check the internet connection and run start.bat again.' }
}
# rebuild the web app when its sources are newer, for example after git pull
$built = Get-Item 'dist\index.html' -ErrorAction SilentlyContinue
$newest = Get-ChildItem src, shared, public, index.html -Recurse -File | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $built -or $newest.LastWriteTime -gt $built.LastWriteTime) {
    Write-Step 'Building the web app'
    npm run build
    if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'The web build failed, see the messages above.' }
}

$port = if ($env:PORT) { [int]$env:PORT } else { 5173 }
$url = "http://localhost:$port"
$info = Get-Status $url
if ($info) { Write-Step "A backend is already running on port $port, using it" }
elseif (-not $Node) {
    Write-Step 'Starting the C# backend in its own window (the first start builds it, about a minute)'
    $reason = Join-Path $env:TEMP "ratha-backend-$port.txt"   # run.ps1 writes here why it could not start
    Remove-Item $reason -ErrorAction SilentlyContinue
    Start-Backend 'RATHA C# backend' "& '$PSScriptRoot\backend\run.ps1' -ReportTo '$reason'"
    $deadline = (Get-Date).AddMinutes(5)
    while (-not ($info = Get-Status $url) -and -not (Test-Path $reason) -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
    if (-not $info) {
        $why = if ($guard) { 'Windows blocked it (Smart App Control is on and the backend is not signed).' } elseif (Test-Path $reason) { (Get-Content $reason -Raw).Trim() } else { 'It did not answer within 5 minutes.' }
        Write-Host "The C# backend cannot run on this laptop: $why" -ForegroundColor Yellow
        Write-Host 'Its window shows the details and can be closed. More in SETUP.md.' -ForegroundColor Yellow
    }
}
if (-not $info) {
    Write-Step 'Starting the Node.js backend in its own window: the same simulator, AI and addresses'
    Start-Backend 'RATHA Node backend' 'node server/index.js --prod'
    $deadline = (Get-Date).AddMinutes(1)
    while (-not ($info = Get-Status $url)) {
        if ((Get-Date) -gt $deadline) { Stop-WithHelp 'No backend started. Look at the "RATHA Node backend" window for the reason.' }
        Start-Sleep 1
    }
}
Write-Host "Backend: $($info.backend)" -ForegroundColor Green

Write-Step 'Opening the status page and the Unity app'
Start-Process "$url/backend"
Open-Unity $url
Write-Host "`nReady."
Write-Host "  Web app      $url"
Write-Host "  Status page  $url/backend"
if ($info.phoneUrl) { Write-Host "  Phone        $($info.phoneUrl)   (same Wi-Fi, accept the certificate warning once)" }
if ($info.phoneUrl) { Write-Host "  VR headset   $($info.phoneUrl)/vr   (QR code: http://localhost:$port/vr)" }
if ($info.phoneUrl) { Write-Host "  AR headset   $($info.phoneUrl)/ar   (front cover off; QR code: http://localhost:$port/ar)" }
Write-Host '  Presenter    press F5 in the Unity app, then Space for each scene'
Write-Host 'Keep the backend window open during the demo.'
