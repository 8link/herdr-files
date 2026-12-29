# Installs herdr-files, on the Windows computer where you use the Herdr app, with the app open:
#
#   irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1 | iex
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1))) -Uninstall
#
# Adds the mods, Transfer and Disk buttons next to Files, and the right-click items.
# Works on copies of your layout and tab bar; the originals stay as they are.
# From a checkout, .\install.ps1 installs the files beside it. Run again to update.
# With -Update it stops when the newest version is already there: the Updates window runs that.
# HERDR_FILES_REPO and HERDR_FILES_REF pick another repository, or a branch, tag or commit.
# For Windows PowerShell 5.1 and PowerShell 7. ASCII only: 5.1 misreads anything else.
param([switch]$Uninstall, [switch]$Update)

# Its own scope: under `irm | iex` it would otherwise set the caller's variables.
& {
param([bool]$Uninstall, [bool]$Update, [string]$Here)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

# throw, not exit: under `irm | iex`, exit would close the person's window.
function Fail($why) { throw "herdr-files: $why" }

$utf8 = New-Object Text.UTF8Encoding $false
function Read-Text($path) { [IO.File]::ReadAllText($path, $utf8) }
function Save-Text($path, $text) {
    # A sibling file, then a rename: Herdr reloads on save and must not see half a file.
    $new = Join-Path (Split-Path $path) (".herdr-files-" + [guid]::NewGuid().ToString("N"))
    [IO.File]::WriteAllText($new, $text, $utf8)
    # With a backup: Windows can fail halfway, and then the old file is only there.
    $old = "$new.old"
    try { [IO.File]::Replace($new, $path, $old) }
    catch {
        if (-not (Test-Path -LiteralPath $path) -and (Test-Path -LiteralPath $old)) { [IO.File]::Move($old, $path) }
        Remove-Item -LiteralPath $new -Force -ErrorAction SilentlyContinue
        throw
    }
    Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue
}
function Has-Text($path, $text) { (Test-Path -LiteralPath $path -PathType Leaf) -and (Read-Text $path).Contains($text) }

# herdr-app is a window program: PowerShell does not wait for those, and 5.1
# drops quotes in arguments. So it is started directly.
function Herdr([string[]]$arguments) {
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = $app
    $start.Arguments = ($arguments | ForEach-Object { '"' + ($_ -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }) -join " "
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.StandardOutputEncoding = $utf8
    $start.StandardErrorEncoding = $utf8
    $process = [Diagnostics.Process]::Start($start)
    $errors = $process.StandardError.ReadToEndAsync()
    $output = $process.StandardOutput.ReadToEnd()
    $process.WaitForExit()
    [pscustomobject]@{ Ok = $process.ExitCode -eq 0; Output = $output; Error = $errors.Result.Trim() }
}
function Get-Layout {
    $status = Herdr @("status")
    if (-not $status.Ok) { Fail "Herdr is not running. Open it from the Start menu, then run this again" }
    $name = ($status.Output | ConvertFrom-Json).layout
    if (-not $name) { Fail "cannot read the current layout from: herdr-app status" }
    $name
}
# As JSON: a layout called 98 would be a number in `--name 98`.
function Switch-To($name) { Herdr @("do", "layout.switch", (ConvertTo-Json -Compress @{ name = $name })) }
function Wait-File($path) {
    for ($i = 0; -not (Test-Path -LiteralPath $path); $i++) {
        if ($i -gt 50) { Fail "Herdr did not create $path" }
        Start-Sleep -Milliseconds 100
    }
}

# A file's code with parts (files in install\) added, or null if this Herdr's is different.
function Add-Button($file, $from, [string[]]$buttons) {
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    $code = (Read-Text $file).Replace("`r`n", "`n")
    foreach ($button in $buttons) {
        # Assigned first: 5.1 hands a JSON list on as one item.
        $changes = Read-Text (Join-Path $from "install\$button.json") | ConvertFrom-Json
        foreach ($change in $changes) {
            $at = $code.IndexOf($change.old, [StringComparison]::Ordinal)
            if ($at -lt 0 -or $code.IndexOf($change.old, $at + 1, [StringComparison]::Ordinal) -ge 0) { return $null }
            $code = $code.Substring(0, $at) + $change.new + $code.Substring($at + $change.old.Length)
        }
    }
    $code
}
# The buttons' own code, which the tab bar has to have beside it.
function Copy-ButtonFiles($from) {
    foreach ($file in "herdr-files-disk\disk.js", "herdr-files-disk\disk-button.js", "herdr-files-disk\workspace.js", "herdr-files-agents\agents.js", "herdr-files-agents\agents-button.js", "herdr-files-update\versions.js", "herdr-files-update\updates-button.js") { Copy-Item -LiteralPath (Join-Path $from "mods\$file") -Destination (Join-Path $mods $bar) -Force }
}
# The menu's own code, which the sidebar has to have beside it.
function Copy-MenuFiles($from) {
    foreach ($file in "workspace.js", "space-menu.js") { Copy-Item -LiteralPath (Join-Path $from "mods\herdr-files-disk\$file") -Destination (Join-Path $mods $side) -Force }
}

# A commit as people know it.
function Short($version) { if ($version) { $version.Substring(0, 7) } else { "an older version" } }

# $version: the commit these files are from, or "" if not known.
function Install-Files($from, $version) {
    $versionFile = Join-Path $mods "file-transfer\version"
    $old = if (Test-Path -LiteralPath $versionFile) { (Read-Text $versionFile).Trim() } else { "" }
    if ($Update -and $version) {
        if ($old -ceq $version) {
            Write-Host "No update: you already have the newest version ($(Short $version))."
            return
        }
        Write-Host "Updating from $(Short $old) to $(Short $version)..."
    }
    $layout = Get-Layout
    $new = if ($layout.EndsWith("-herdr-files")) { $layout } else { "$layout-herdr-files" }
    $barFile = Join-Path $mods "$bar\main.js"
    $layoutFile = Join-Path $layouts "$new.json"
    # Only ever change copies this script made.
    if ((Test-Path -LiteralPath (Join-Path $mods $bar)) -and -not (Has-Text $barFile 'mod: "file-transfer"')) {
        Fail "$(Join-Path $mods $bar) exists but is not from this installer (or a run was interrupted). Rename or delete it, then run this again"
    }
    $menuFile = Join-Path $mods "$side\menus.js"
    $spacesFile = Join-Path $mods "$side\spaces.js"
    if ((Test-Path -LiteralPath (Join-Path $mods $side)) -and -not ((Has-Text $menuFile "space-menu.js") -and (Has-Text $spacesFile "height: 400"))) {
        Fail "$(Join-Path $mods $side) exists but is not from this installer (or a run was interrupted). Rename or delete it, then run this again"
    }
    if ((Test-Path -LiteralPath $layoutFile) -and -not (Has-Text $layoutFile '"file-transfer-menu"')) {
        Fail "$layoutFile exists but is not from this installer (or a run was interrupted). Rename or delete it, then run this again"
    }

    # Written again at the end, so that a run cut short is not taken for a finished one.
    if ($old) { Remove-Item -LiteralPath $versionFile -Force }
    foreach ($name in "file-transfer", "file-transfer-menu", "herdr-files-disk", "herdr-files-update", "herdr-files-agents") {
        $to = Join-Path $mods $name
        New-Item -ItemType Directory -Force $to | Out-Null
        Get-ChildItem -LiteralPath (Join-Path $from "mods\$name") -File | Copy-Item -Destination $to -Force
        $check = Herdr @("check", $to)
        if (-not $check.Ok) { Fail "$name does not load: $($check.Error)" }
    }

    # Checked before copying: a copy that cannot get the buttons is of no use.
    $button = $true
    if (-not (Test-Path -LiteralPath $barFile)) {
        if (Add-Button (Join-Path $mods "sheet-tabs\main.js") $from "tab-bar", "disk-button", "agents-button", "updates-button") {
            $r = Herdr @("do", "mod.clone", "--name", "sheet-tabs", "--as", $bar)
            if (-not $r.Ok) { Fail "cannot copy Herdr's tab bar: $($r.Output) $($r.Error)" }
            Wait-File $barFile
            Copy-ButtonFiles $from
            $code = Add-Button $barFile $from "tab-bar", "disk-button", "agents-button", "updates-button"
            if (-not $code) { Fail "cannot add the buttons; delete $(Join-Path $mods $bar), then run this again" }
            Save-Text $barFile $code
        } else {
            $button = $false
            Write-Host "This Herdr version's tab bar is different, so there are no Transfer, Disk, Agents and Updates buttons. Use the right-click menu or the command palette."
        }
    } else {
        # Copies made before the window could be resized give it a fixed size.
        $code = Read-Text $barFile
        $now = $code.Replace('mod: "file-transfer", kind: "window", width: 560, height: 560 }', 'mod: "file-transfer", kind: "window" }')
        if ($now -cne $code) { Save-Text $barFile $now }
        Copy-ButtonFiles $from
        # Copies made before there was a Disk button.
        if (-not $now.Contains("disk-button.js")) {
            $now = Add-Button $barFile $from "disk-button"
            if ($now) { Save-Text $barFile $now }
            else { Write-Host "Your copy of the tab bar was changed, so there is no Disk button. To get it, uninstall and install again." }
        }
        # And before there was an Agents button.
        if (-not (Has-Text $barFile "agents-button.js")) {
            $now = Add-Button $barFile $from "agents-button"
            if ($now) { Save-Text $barFile $now }
            else { Write-Host "Your copy of the tab bar was changed, so there is no Agents button. To get it, uninstall and install again." }
        }
        # And before the Updates button was here instead of in the Transfer window.
        if (-not (Has-Text $barFile "updates-button.js")) {
            $now = Add-Button $barFile $from "updates-button"
            if ($now) { Save-Text $barFile $now }
            else { Write-Host "Your copy of the tab bar was changed, so there is no Updates button. To get it, uninstall and install again." }
        }
    }

    # The sidebar's list of spaces, with a few more items in its right-click menu.
    $spaceMenu = $true
    if (Test-Path -LiteralPath (Join-Path $mods $side)) { Copy-MenuFiles $from }
    elseif ((Add-Button (Join-Path $mods "sheet-side\menus.js") $from "space-menu") -and (Add-Button (Join-Path $mods "sheet-side\spaces.js") $from "space-menu-size")) {
        $r = Herdr @("do", "mod.clone", "--name", "sheet-side", "--as", $side)
        if (-not $r.Ok) { Fail "cannot copy Herdr's sidebar: $($r.Output) $($r.Error)" }
        Wait-File (Join-Path $mods "$side\mod.json")
        Copy-MenuFiles $from
        $menuCode = Add-Button $menuFile $from "space-menu"
        $spacesCode = Add-Button $spacesFile $from "space-menu-size"
        if (-not $menuCode -or -not $spacesCode) { Fail "cannot change the menu of the spaces; delete $(Join-Path $mods $side), then run this again" }
        Save-Text $menuFile $menuCode
        Save-Text $spacesFile $spacesCode
    } else {
        $spaceMenu = $false
        Write-Host "This Herdr version's sidebar is different, so the right-click menu of a space stays as it is."
    }
    if ($spaceMenu -and -not (Herdr @("check", (Join-Path $mods $side))).Ok) {
        $spaceMenu = $false
        Write-Host "The copy of the sidebar does not load, so Herdr's own is used."
    }

    if (-not (Test-Path -LiteralPath $layoutFile)) {
        $r = Herdr @("do", "layout.clone", (ConvertTo-Json -Compress @{ name = $layout; as = $new }))
        if (-not $r.Ok) { Fail "cannot copy the layout ${layout}: $($r.Output) $($r.Error)" }
        Wait-File $layoutFile
    }

    # As text: Windows PowerShell 5.1 can change other parts of JSON it writes back.
    $text = Read-Text $layoutFile
    $uses = '("mod"\s*:\s*)"(sheet-tabs|sheet-tabs-herdr-files)"'
    $found = $text -cmatch $uses
    $text = $text -creplace $uses, ('${1}"' + $(if ($button) { $bar } else { "sheet-tabs" }) + '"')
    # Only the list of spaces: the sidebar's other parts stay Herdr's own.
    $sideNow = '"' + $(if ($spaceMenu) { $side } else { "sheet-side" }) + '"'
    $text = $text -creplace '("mod"\s*:\s*)"sheet-side(?:-herdr-files)?"(\s*,\s*"props"\s*:\s*\{\s*"part"\s*:\s*"spaces")', ('${1}' + $sideNow + '${2}')
    $text = $text -creplace '("props"\s*:\s*\{\s*"part"\s*:\s*"spaces"\s*\}\s*,\s*"mod"\s*:\s*)"sheet-side(?:-herdr-files)?"', ('${1}' + $sideNow)
    $menu = '("terminal_menu"\s*:\s*)("(?:[^"\\]|\\.)*"|null)'
    if ($text -cmatch $menu) { $text = $text -creplace $menu, '${1}"file-transfer-menu"' }
    else { $text = ([regex]'\{').Replace($text, "{`n  `"terminal_menu`": `"file-transfer-menu`",", 1) }
    try { $menuNow = ($text | ConvertFrom-Json).terminal_menu } catch { $menuNow = $null }
    if ($menuNow -cne "file-transfer-menu") { Fail "cannot change $layoutFile" }
    Save-Text $layoutFile $text
    if (-not $found) { Write-Host "Your layout does not use Herdr's standard tab bar, so there is no button. Use the right-click menu or the command palette." }

    if ($button) {
        $check = Herdr @("check", (Join-Path $mods $bar))
        if (-not $check.Ok) { Fail "the tab bar copy does not load; switch back to layout $layout in Settings. $($check.Error)" }
    }
    # Not when it is on already: that would close open windows, such as the Updates window.
    if ($layout -cne $new) {
        $r = Switch-To $new
        if (-not $r.Ok) { Fail "cannot switch to layout $new; pick it in Settings" }
    }
    if ($version) { [IO.File]::WriteAllText($versionFile, "$version`n", $utf8) }
    if ($Update) { Write-Host "Updated to $(Short $version)."; return }
    Write-Host "Done. Layout `"$new`" is on. Click a terminal, then Transfer or Disk."
}

function Uninstall-Files {
    $layout = Get-Layout
    if ($layout.EndsWith("-herdr-files")) {
        $layout = $layout.Substring(0, $layout.Length - "-herdr-files".Length)
        $r = Switch-To $layout
        if (-not $r.Ok) { Fail "cannot switch to layout $layout; pick another in Settings, then run this again" }
        for ($i = 0; (Get-Layout) -cne $layout; $i++) {
            if ($i -gt 30) { Fail "Herdr stayed on its layout; pick another in Settings, then run this again" }
            Start-Sleep -Milliseconds 100
        }
    }
    if (Test-Path -LiteralPath $layouts) {
        Get-ChildItem -LiteralPath $layouts -Filter "*-herdr-files.json" -File | Where-Object { Has-Text $_.FullName '"file-transfer-menu"' } | Remove-Item -Force
        # A layout of your own that uses the mods would break without them.
        foreach ($file in Get-ChildItem -LiteralPath $layouts -Filter "*.json" -File) {
            if ((Read-Text $file.FullName) -cmatch '"(file-transfer|file-transfer-menu|herdr-files-disk|herdr-files-update|herdr-files-agents|sheet-tabs-herdr-files|sheet-side-herdr-files)"') {
                Fail "$($file.FullName) uses these mods, so they were kept. Change it, then run this again"
            }
        }
    }
    if (Has-Text (Join-Path $mods "$bar\main.js") 'mod: "file-transfer"') { Remove-Item -LiteralPath (Join-Path $mods $bar) -Recurse -Force }
    if (Has-Text (Join-Path $mods "$side\menus.js") "space-menu.js") { Remove-Item -LiteralPath (Join-Path $mods $side) -Recurse -Force }
    foreach ($name in "file-transfer", "file-transfer-menu", "herdr-files-disk", "herdr-files-update", "herdr-files-agents") {
        $folder = Join-Path $mods $name
        if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
    }
    Write-Host "herdr-files is uninstalled. Layout `"$layout`" is on."
}

$bar = "sheet-tabs-herdr-files"
$side = "sheet-side-herdr-files"
$app = $env:HERDR_APP
if (-not $app) {
    $command = Get-Command herdr-app -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $app = if ($command) { $command.Source } else { Join-Path $env:LOCALAPPDATA "Programs\herdr-app\herdr-app.exe" }
}
if (-not (Test-Path -LiteralPath $app)) { Fail "the Herdr app is not installed (no herdr-app in PATH)" }
# The same folder as the app: ~\.config\herdr-app, on Windows too.
$root = $env:HERDR_APP_HOME
if (-not $root) { $root = Join-Path $(if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE ".config" }) "herdr-app" }
$mods = Join-Path $root "mods"
$layouts = Join-Path $root "layouts"
if (-not (Test-Path -LiteralPath $mods)) { Fail "no Herdr app folder at $root. Open Herdr once, then run this again" }

if ($Uninstall) { Uninstall-Files; return }
if ($Here -and (Test-Path -LiteralPath (Join-Path $Here "mods\file-transfer\main.js"))) { Install-Files $Here ""; return }

$repo = if ($env:HERDR_FILES_REPO) { $env:HERDR_FILES_REPO } else { "8link/herdr-files" }
$ref = if ($env:HERDR_FILES_REF) { $env:HERDR_FILES_REF } else { "main" }
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("herdr-files-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $tmp | Out-Null
try {
    # Old Windows PowerShell setups do not offer TLS 1.2 by themselves.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Write-Host "Downloading $repo ($ref)..."
    try { Invoke-WebRequest -UseBasicParsing "https://codeload.github.com/$repo/zip/$ref" -OutFile "$tmp\files.zip" }
    catch { Fail "cannot download $repo ($ref): $($_.Exception.Message)" }
    # GitHub puts the commit into the archive, as the comment a .zip ends with.
    $bytes = [IO.File]::ReadAllBytes((Join-Path $tmp "files.zip"))
    $version = if ($bytes.Length -gt 40) { [Text.Encoding]::ASCII.GetString($bytes, $bytes.Length - 40, 40) } else { "" }
    if ($version -cnotmatch '^[0-9a-f]{40}$') { $version = "" }
    Expand-Archive -LiteralPath "$tmp\files.zip" -DestinationPath "$tmp\files"
    $from = Get-ChildItem -LiteralPath "$tmp\files" -Directory | Select-Object -First 1
    if (-not $from -or -not (Test-Path -LiteralPath (Join-Path $from.FullName "install\tab-bar.json"))) { Fail "the download is not complete; try again" }
    Install-Files $from.FullName $version
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
} -Uninstall $Uninstall.IsPresent -Update $Update.IsPresent -Here $PSScriptRoot
