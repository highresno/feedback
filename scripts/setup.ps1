# Feedback setup. Paste this one line into PowerShell:
#   irm https://raw.githubusercontent.com/highresno/feedback/main/scripts/setup.ps1 | iex
# Installs what is missing (Git, Node, Rust, C++ build tools, GitHub CLI), builds Feedback from main
# in %LOCALAPPDATA%\Feedback\src, installs it to ...\app\current and adds Start menu and desktop shortcuts.
# Safe to run again: it repairs and rebuilds.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Repo = 'https://github.com/highresno/feedback'
$Root = Join-Path $env:LOCALAPPDATA 'Feedback'
$Src = Join-Path $Root 'src'
$Current = Join-Path $Root 'app\current'

function Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
    [Environment]::GetEnvironmentVariable('Path', 'User') + ';' +
    (Join-Path $env:USERPROFILE '.cargo\bin')
}
# Native commands do not stop the script on failure by themselves
function Run {
  $exe, $rest = $args
  & $exe @rest
  if ($LASTEXITCODE -ne 0) { throw "Failed: $($args -join ' ')" }
}
function Install($cmd, $id, $extra = @()) {
  if (Have $cmd) { Write-Host "$cmd is installed"; return }
  Step "Installing $id"
  winget install --id $id -e --silent --accept-source-agreements --accept-package-agreements @extra
  Refresh-Path
  if (-not (Have $cmd)) { throw "$id did not install. Run this script again in a new PowerShell window." }
}

# winget is often installed but not on PATH, or not registered for this user yet
function Find-Winget {
  Refresh-Path
  $apps = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps'
  if ((Test-Path (Join-Path $apps 'winget.exe')) -and ($env:Path -notlike "*$apps*")) { $env:Path += ";$apps" }
  Have winget
}
if (-not (Find-Winget)) {
  Step 'Setting up winget'
  try { Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe } catch { }
}
if (-not (Find-Winget)) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Force -Scope CurrentUser | Out-Null
  Install-Module -Name Microsoft.WinGet.Client -Force -Scope CurrentUser -Repository PSGallery -AllowClobber
  Import-Module Microsoft.WinGet.Client
  Repair-WinGetPackageManager -Latest -Force
}
if (-not (Find-Winget)) {
  throw "winget could not be set up. Install 'App Installer' from the Microsoft Store, then run this line again."
}

Step 'Checking tools'
Install git Git.Git
Install node OpenJS.NodeJS.LTS
Install gh GitHub.cli
Install rustup Rustlang.Rustup

# The C++ build tools Rust needs on Windows
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vc = if (Test-Path $vswhere) { & $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath } else { $null }
if (-not $vc) {
  Step 'Installing Visual Studio C++ build tools (takes a while)'
  winget install --id Microsoft.VisualStudio.2022.BuildTools -e --silent --accept-source-agreements --accept-package-agreements `
    --override '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended'
} else {
  Write-Host 'C++ build tools are installed'
}

Step 'Setting up Rust'
Run rustup default stable
Refresh-Path

# gh sends build and crash reports to the AI as GitHub issues
$ErrorActionPreference = 'Continue'
gh auth status *> $null
$loggedIn = $LASTEXITCODE -eq 0
$ErrorActionPreference = 'Stop'
if (-not $loggedIn) {
  Step 'Log in to GitHub (a browser opens)'
  gh auth login --web --git-protocol https
}

Step 'Getting the code'
if (Test-Path (Join-Path $Src '.git')) {
  Run git -C $Src fetch --quiet origin main
  Run git -C $Src checkout --quiet --force --detach origin/main
} else {
  New-Item -ItemType Directory -Force (Split-Path $Src) | Out-Null
  Run git clone --quiet $Repo $Src
}

Get-Process feedback, feedback-updater -ErrorAction SilentlyContinue | Stop-Process -Force

Push-Location $Src
try {
  Step 'Installing packages'
  Run npm ci --no-audit --no-fund
  Step 'Building the window'
  Run npm run build:ui
  Step 'Building Feedback (the first build takes a few minutes, later updates only build what changed)'
  Run cargo build --release
} finally {
  Pop-Location
}

Step 'Installing'
New-Item -ItemType Directory -Force $Current | Out-Null
foreach ($f in 'feedback.exe', 'feedback-updater.exe') {
  Copy-Item (Join-Path $Src "target\release\$f") $Current -Force
}

$shell = New-Object -ComObject WScript.Shell
foreach ($dir in [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop')) {
  $lnk = $shell.CreateShortcut((Join-Path $dir 'Feedback.lnk'))
  $lnk.TargetPath = Join-Path $Current 'feedback.exe'
  $lnk.WorkingDirectory = $Current
  $lnk.IconLocation = (Join-Path $Current 'feedback.exe') + ',0'
  $lnk.Save()
}

Write-Host "`nFeedback is installed. Start it from the Feedback shortcut on the desktop or in the Start menu." -ForegroundColor Green
Start-Process (Join-Path $Current 'feedback.exe')
