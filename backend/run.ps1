# Starts the C# backend on http://localhost:5173 (status page: /backend). Needs the .NET 8 SDK; the one inside Unity 6 works too.
# -Test runs the parity test instead: the C# AI and simulator against the JavaScript reference.
# -ReportTo <file> writes there why the backend could not start (start.ps1 waits for it).
param([switch]$Test, [string]$ReportTo)
$ErrorActionPreference = 'Stop'
trap { if ($ReportTo) { Set-Content -Path $ReportTo -Value "$_" -Encoding utf8 }; break }
$env:DOTNET_CLI_TELEMETRY_OPTOUT = 1
$env:DOTNET_NOLOGO = 1
$dotnet = $null
if (Get-Command dotnet -ErrorAction SilentlyContinue) {
    if (dotnet --list-sdks | Where-Object { [int]($_.Split('.')[0]) -eq 8 }) { $dotnet = 'dotnet' }
}
if (-not $dotnet) {
    $dotnet = Get-ChildItem "$env:ProgramFiles\Unity\Hub\Editor\*\Editor\Data\DotNetSdk\dotnet.exe" -ErrorAction SilentlyContinue |
        Select-Object -Last 1 -ExpandProperty FullName
}
if (-not $dotnet) { throw 'No .NET SDK found. Install .NET 8 from https://dotnet.microsoft.com/download or Unity 6.' }
if ($Test) {
    & $dotnet run --project "$PSScriptRoot\Ratha.Tests" -v q
    if ($LASTEXITCODE -ne 0) { Write-Host 'If it says "Application Control policy" or 0x800711C7 above: Windows blocks programs that are not signed, see SETUP.md.' -ForegroundColor Yellow }
    exit $LASTEXITCODE
}
if (-not (Test-Path "$PSScriptRoot\..\dist\index.html")) { Write-Warning 'Web app not built yet: run "npm install" and "npm run build" to serve it from here.' }
else {
    $newest = Get-ChildItem "$PSScriptRoot\..\src", "$PSScriptRoot\..\shared" -Recurse -File | Sort-Object LastWriteTime | Select-Object -Last 1
    if ($newest.LastWriteTime -gt (Get-Item "$PSScriptRoot\..\dist\index.html").LastWriteTime) { Write-Warning 'The web app has changed since it was built: run "npm run build", or the browser shows the old one.' }
}
$port = if ($env:PORT) { [int]$env:PORT } else { 5173 }
if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "Port $port is already in use: the backend (or the Node server) is probably running already. Open http://localhost:$port/backend" }
& $dotnet build "$PSScriptRoot\Ratha.Server" -c Release -v q -nr:false
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
& $dotnet "$PSScriptRoot\Ratha.Server\bin\Release\net8.0\Ratha.Server.dll"
if ($LASTEXITCODE -ne 0) { throw 'It stopped with an error, shown in its window. If that says "Application Control policy" or 0x800711C7, Windows blocks it because it is not signed.' }
