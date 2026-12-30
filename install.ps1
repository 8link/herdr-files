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
# The copies of Herdr's tab bar and sidebar with our parts added. install\copies.py does the same for install.sh.
# copies.json tells what is changed and added, and herdr-files.json in a copy what it was made of.
$note = "herdr-files.json"
# Herdr itself puts the .d.ts and jsconfig.json into every mod, and changes them with its updates.
function Get-Names($folder) { Get-ChildItem -LiteralPath $folder -File -Force | Where-Object { $_.Name -cnotin $note, "jsconfig.json" -and -not $_.Name.EndsWith(".d.ts") -and -not $_.Name.StartsWith(".herdr-files-") } | ForEach-Object { $_.Name } }
function Get-Digest($path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Get-Lengths($folder) {
    $lengths = @{}
    if (Test-Path -LiteralPath $folder) { foreach ($file in Get-Names $folder) { if ($file.EndsWith(".js")) { $lengths[$file] = (Read-Text (Join-Path $folder $file)).Length } } }
    $lengths
}
function Get-Note($copy) {
    $path = Join-Path $copy $note
    if (Test-Path -LiteralPath $path) { try { Read-Text $path | ConvertFrom-Json } catch { $null } }
}
function Put-File($path, $bytes) {
    if (Test-Path -LiteralPath $path) {
        if ([Convert]::ToBase64String([IO.File]::ReadAllBytes($path)) -ceq [Convert]::ToBase64String($bytes)) { return }
        Save-Text $path $utf8.GetString($bytes)
    } else { [IO.File]::WriteAllBytes($path, $bytes) }
}
function Put-Note($copy, $source, $made) {
    $text = ConvertTo-Json @{ source = $source; made = $made }
    [IO.File]::WriteAllText((Join-Path $copy $note), $text, $utf8)
}
function Add-Ours($from, $parts, $copy) {
    foreach ($file in $parts.add) { Put-File (Join-Path $copy ($file -split "/")[-1]) ([IO.File]::ReadAllBytes((Join-Path $from "mods/$file"))) }
}
function Back-Up($path) {
    $folder = Join-Path $root "herdr-files-backup"
    New-Item -ItemType Directory -Force $folder | Out-Null
    $to = Join-Path $folder ((Get-Date -Format "yyyyMMdd-HHmmss-") + (Split-Path $path -Leaf))
    Copy-Item -LiteralPath $path -Destination $to -Recurse
    $to
}
# Whether Herdr has other files than those the copies were made of.
function Test-Stale {
    foreach ($name in "sheet-tabs", "sheet-side") {
        $old = Get-Note (Join-Path $mods "$name-herdr-files")
        if (-not $old -or -not $old.source) { continue }
        foreach ($file in $old.source.PSObject.Properties) {
            $path = Join-Path $mods "$name\$($file.Name)"
            if (-not (Test-Path -LiteralPath $path) -or (Read-Text $path).Length -ne $file.Value) { return $true }
        }
    }
    $false
}
# The copy of Herdr's $name with our parts, new or made anew; whether there is one to use.
# Not where it is used until it is complete.
function Make-Copy($name, $from) {
    $parts = (Read-Text (Join-Path $from "install\copies.json") | ConvertFrom-Json).$name
    $source = Join-Path $mods $name
    $copy = "$source-herdr-files"
    $fresh = "$copy-new"
    if (Test-Path -LiteralPath $fresh) { Remove-Item -LiteralPath $fresh -Recurse -Force }
    $fits = $true
    foreach ($file in $parts.change.PSObject.Properties) { if (-not (Add-Button (Join-Path $source $file.Name) $from $file.Value)) { $fits = $false } }
    if (-not $fits) {
        if (-not (Test-Path -LiteralPath $copy)) { return $false }
        Write-Host "This Herdr version's $name is different, so your copy of the one before stays."
        Add-Ours $from $parts $copy
        $old = Get-Note $copy
        Put-Note $copy (Get-Lengths $source) $(if ($old) { $old.made })
    } else {
        $r = Herdr @("do", "mod.clone", "--name", $name, "--as", "$name-herdr-files-new")
        if (-not $r.Ok) { Fail "cannot copy Herdr's ${name}: $($r.Output) $($r.Error)" }
        Wait-File (Join-Path $fresh "mod.json")
        foreach ($file in $parts.change.PSObject.Properties) {
            $path = Join-Path $fresh $file.Name
            $code = Add-Button $path $from $file.Value
            if (-not $code) { Fail "cannot change $path" }
            Save-Text $path $code
        }
        $made = @{}
        foreach ($file in @(Get-Names $fresh)) {
            $path = Join-Path $fresh $file
            # Herdr has written the copy's name into it.
            $text = Read-Text $path
            $now = $text.Replace("$name-herdr-files-new", "$name-herdr-files")
            if ($now -cne $text) { Save-Text $path $now }
            $made[$file] = Get-Digest $path
        }
        Add-Ours $from $parts $fresh
        if (Test-Path -LiteralPath $copy) {
            $old = Get-Note $copy
            $changed = $false
            if ($old -and $old.made) {
                foreach ($file in $old.made.PSObject.Properties) {
                    $path = Join-Path $copy $file.Name
                    if (-not (Test-Path -LiteralPath $path) -or (Get-Digest $path) -cne $file.Value) { $changed = $true }
                }
                if ($changed) {
                    Write-Host "You changed $copy, so it stays as it is. For a new one, uninstall and install again."
                    Add-Ours $from $parts $copy
                    Put-Note $copy (Get-Lengths $source) $old.made
                }
            } else {
                # Made before there were notes, or not finished: it can't be told whether somebody changed it.
                $same = $true
                foreach ($file in $made.Keys) {
                    $path = Join-Path $copy $file
                    if ($file -cne "mod.json" -and (-not (Test-Path -LiteralPath $path) -or (Read-Text $path).Replace("`r`n", "`n") -cne (Read-Text (Join-Path $fresh $file)).Replace("`r`n", "`n"))) { $same = $false }
                }
                if (-not $same) { Write-Host "Made $copy anew. The one before is in $(Back-Up $copy)" }
            }
            if (-not $changed) {
                # What the others import first, and the note last: without it a run cut short here is not taken for somebody's change.
                Remove-Item -LiteralPath (Join-Path $copy $note) -Force -ErrorAction SilentlyContinue
                $names = @(Get-Names $fresh)
                foreach ($file in @($names | Where-Object { -not $made.ContainsKey($_) }) + @($names | Where-Object { $made.ContainsKey($_) -and $_ -cne "main.js" }) + @("main.js")) {
                    Put-File (Join-Path $copy $file) ([IO.File]::ReadAllBytes((Join-Path $fresh $file)))
                }
                foreach ($file in @(Get-Names $copy)) { if ($names -cnotcontains $file) { Remove-Item -LiteralPath (Join-Path $copy $file) -Force } }
                Put-Note $copy (Get-Lengths $source) $made
            }
            Remove-Item -LiteralPath $fresh -Recurse -Force
        } else {
            Put-Note $fresh (Get-Lengths $source) $made
            # Herdr may be reading it just now.
            for ($i = 0; ; $i++) {
                try { [IO.Directory]::Move($fresh, $copy); break }
                catch { if ($i -ge 30) { throw }; Start-Sleep -Milliseconds 100 }
            }
        }
    }
    $check = Herdr @("check", $copy)
    if (-not $check.Ok) { Write-Host "The copy of $name does not load. $($check.Error)" }
    $check.Ok
}

# The layout's text with $to for the block that shows the list of spaces, which is also what the sidebar shows if not told.
# Its other parts stay Herdr's own.
function Set-Spaces($text, $to) {
    $open = New-Object Collections.Stack
    $objects = New-Object Collections.ArrayList
    foreach ($token in [regex]::Matches($text, '"(?:[^"\\]|\\.)*"|[{}]')) {
        if ($token.Value -ceq "{") { $open.Push($token.Index) }
        elseif ($token.Value -ceq "}" -and $open.Count) { [void]$objects.Add(@($open.Pop(), $token.Index)) }
    }
    $uses = @([regex]::Matches($text, '("mod"\s*:\s*)"sheet-side(?:-herdr-files)?"'))
    [array]::Reverse($uses)
    $before = $text
    foreach ($use in $uses) {
        # Inner objects end first.
        $object = $objects | Where-Object { $_[0] -lt $use.Index -and $_[1] -gt $use.Index } | Select-Object -First 1
        if (-not $object) { continue }
        $part = ($before.Substring($object[0], $object[1] - $object[0] + 1) | ConvertFrom-Json).props.part
        if ($part -and $part -cne "spaces") { continue }
        $text = $text.Substring(0, $use.Index) + $use.Groups[1].Value + "`"$to`"" + $text.Substring($use.Index + $use.Length)
    }
    $text
}

# The layout's text with the windows that can be docked added to the right panel, beside Herdr's Files and Changes.
function Add-Docked($text) {
    $open = New-Object Collections.Stack
    $key = ""; $last = ""
    foreach ($token in [regex]::Matches($text, '"(?:[^"\\]|\\.)*"|[{}\[\]:,]')) {
        $value = $token.Value
        if ($value -ceq "{" -or $value -ceq "[") { $open.Push(@{ Key = $key; Id = ""; Type = ""; List = $null; End = $token.Index }); $key = "" }
        elseif ($value -ceq "}" -or $value -ceq "]") {
            if (-not $open.Count) { return $text }
            $done = $open.Pop()
            if ($value -ceq "]" -and $open.Count) {
                if ($done.Key -ceq "children") { $open.Peek().List = @($done.End, $token.Index) }
            } elseif ($value -ceq "}" -and $done.Id -ceq '"panel-body"' -and $done.Type -ceq '"stack"' -and $done.List) {
                $from, $to = $done.List
                $children = $text.Substring($from + 1, $to - $from - 1)
                $there = @(("[" + $children + "]") | ConvertFrom-Json | ForEach-Object { $_ } | ForEach-Object { $_.id })
                $more = @("file-transfer", "herdr-files-disk", "herdr-files-agents", "herdr-files-drawer" | Where-Object { $there -cnotcontains $_ } | ForEach-Object { "{ `"id`": `"$_`", `"type`": `"block`", `"content`": { `"mod`": `"$_`", `"props`": { `"docked`": true } } }" })
                if (-not $more.Count) { return $text }
                return $text.Substring(0, $from + 1) + $children.TrimEnd() + $(if ($children.Trim()) { ", " }) + ($more -join ", ") + $text.Substring($to)
            }
            $key = ""
        }
        elseif ($value -ceq ":") { $key = $last.Trim('"') }
        elseif ($value -ceq ",") { $key = "" }
        else {
            if ($open.Count -and $key -ceq "id") { $open.Peek().Id = $value }
            if ($open.Count -and $key -ceq "type") { $open.Peek().Type = $value }
            $last = $value
        }
    }
    $text
}

# A commit as people know it.
function Short($version) { if ($version) { $version.Substring(0, 7) } else { "an older version" } }

# $version: the commit these files are from, or "" if not known.
function Install-Files($from, $version) {
    $versionFile = Join-Path $mods "file-transfer\version"
    $old = if (Test-Path -LiteralPath $versionFile) { (Read-Text $versionFile).Trim() } else { "" }
    if ($Update -and $version) {
        if ($old -cne $version) { Write-Host "Updating from $(Short $old) to $(Short $version)..." }
        elseif (Test-Stale) { Write-Host "Herdr's tab bar or sidebar has changed. Making the copies of them anew..." }
        else {
            Write-Host "No update: you already have the newest version ($(Short $version))."
            return
        }
    }
    $layout = Get-Layout
    $new = if ($layout.EndsWith("-herdr-files")) { $layout } else { "$layout-herdr-files" }
    $layoutFile = Join-Path $layouts "$new.json"
    # Not finished, or not from here.
    if ((Test-Path -LiteralPath $layoutFile) -and -not (Has-Text $layoutFile '"file-transfer-menu"')) { [void](Back-Up $layoutFile) }

    # Written again at the end, so that a run cut short is not taken for a finished one.
    if ($old) { Remove-Item -LiteralPath $versionFile -Force }
    foreach ($name in "herdr-files-dock", "file-transfer", "file-transfer-menu", "herdr-files-disk", "herdr-files-update", "herdr-files-agents", "herdr-files-drawer") {
        $to = Join-Path $mods $name
        New-Item -ItemType Directory -Force $to | Out-Null
        # First: the others use it.
        Copy-Item -LiteralPath (Join-Path $from "mods\herdr-files-dock\dock.js") -Destination $to -Force
        Get-ChildItem -LiteralPath (Join-Path $from "mods\$name") -File | Copy-Item -Destination $to -Force
        $check = Herdr @("check", $to)
        if (-not $check.Ok) { Fail "$name does not load: $($check.Error)" }
    }

    $button = Make-Copy "sheet-tabs" $from
    if (-not $button) { Write-Host "So Herdr's own tab bar is used, without the Transfer, Disk, Agents, Drawer and Updates buttons. Use the right-click menu or the command palette." }
    # The sidebar's list of spaces, with a few more items in its right-click menu.
    $spaceMenu = Make-Copy "sheet-side" $from
    if (-not $spaceMenu) { Write-Host "So the right-click menu of a space stays as it is." }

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
    $text = Set-Spaces $text $(if ($spaceMenu) { $side } else { "sheet-side" })
    $text = Add-Docked $text
    $menu = '("terminal_menu"\s*:\s*)("(?:[^"\\]|\\.)*"|null)'
    if ($text -cmatch $menu) { $text = $text -creplace $menu, '${1}"file-transfer-menu"' }
    else { $text = ([regex]'\{').Replace($text, "{`n  `"terminal_menu`": `"file-transfer-menu`",", 1) }
    try { $menuNow = ($text | ConvertFrom-Json).terminal_menu } catch { $menuNow = $null }
    if ($menuNow -cne "file-transfer-menu") { Fail "cannot change $layoutFile" }
    Save-Text $layoutFile $text
    if (-not $found) { Write-Host "Your layout does not use Herdr's standard tab bar, so there is no button. Use the right-click menu or the command palette." }

    # Not when it is on already: that would close open windows, such as the Updates window.
    if ($layout -cne $new) {
        $r = Switch-To $new
        if (-not $r.Ok) { Fail "cannot switch to layout $new; pick it in Settings" }
    }
    # For updates from the same place.
    $sourceFile = Join-Path $mods "file-transfer\source"
    if ($version -and "$repo $ref" -cne "8link/herdr-files main") { [IO.File]::WriteAllText($sourceFile, "$repo $ref`n", $utf8) }
    elseif (Test-Path -LiteralPath $sourceFile) { Remove-Item -LiteralPath $sourceFile -Force }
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
            if ((Read-Text $file.FullName) -cmatch '"(file-transfer|file-transfer-menu|herdr-files-dock|herdr-files-disk|herdr-files-update|herdr-files-agents|herdr-files-drawer|sheet-tabs-herdr-files|sheet-side-herdr-files)"') {
                Fail "$($file.FullName) uses these mods, so they were kept. Change it, then run this again"
            }
        }
    }
    foreach ($name in $bar, $side) {
        $copy = Join-Path $mods $name
        if (Test-Path -LiteralPath "$copy-new") { Remove-Item -LiteralPath "$copy-new" -Recurse -Force }
        if ((Test-Path -LiteralPath (Join-Path $copy $note)) -or (Has-Text (Join-Path $copy "main.js") 'mod: "file-transfer"') -or (Has-Text (Join-Path $copy "menus.js") "space-menu.js")) { Remove-Item -LiteralPath $copy -Recurse -Force }
    }
    foreach ($name in "herdr-files-dock", "file-transfer", "file-transfer-menu", "herdr-files-disk", "herdr-files-update", "herdr-files-agents", "herdr-files-drawer") {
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

# One installer at a time: two would write the same files. Windows deletes it when this ends in any way.
try { $lock = New-Object IO.FileStream (Join-Path $root "herdr-files.lock"), ([IO.FileMode]::OpenOrCreate), ([IO.FileAccess]::ReadWrite), ([IO.FileShare]::None), 1, ([IO.FileOptions]::DeleteOnClose) }
catch { Fail "another installer is running, or $root cannot be written to" }
try {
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
} finally { $lock.Dispose() }
} -Uninstall $Uninstall.IsPresent -Update $Update.IsPresent -Here $PSScriptRoot
