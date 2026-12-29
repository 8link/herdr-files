#!/bin/sh
# Installs herdr-files, on the computer where you use the Herdr app, with the app open:
#
#   curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh
#   curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh -s -- --uninstall
#
# Adds the mods, Transfer and Disk buttons next to Files, and the right-click items.
# Works on copies of your layout and tab bar; the originals stay as they are.
# From a checkout, `sh install.sh` installs the files beside it. Run again to update.
# With --update it stops when the newest version is already there: the Updates window runs that.
# HERDR_FILES_REPO and HERDR_FILES_REF pick another repository, or a branch, tag or commit.
set -eu

fail() { echo "herdr-files: $*" >&2; exit 1; }
wait_for() { i=0; while [ ! -f "$1" ]; do i=$((i+1)); [ $i -gt 50 ] && fail "Herdr did not create $1"; sleep 0.1; done; }

# The app sends commands no input of ours: under `curl | sh` that is this script.
herdr() { "$app" "$@" </dev/null; }

# As JSON: a layout called 98 would be a number in `--name 98`.
switch_to() { herdr do layout.switch "$(python3 -c 'import json,sys; print(json.dumps({"name": sys.argv[1]}))' "$1")" >/dev/null; }

current_layout() {
  status=$(herdr status 2>/dev/null) || fail "Herdr is not running. Open it, then run this again"
  printf '%s' "$status" | python3 -c 'import json,sys; print(json.load(sys.stdin)["layout"])' || fail "cannot read the current layout from: $app status"
}

find_files() {
  # $0 is this file only when run from disk, not under `curl | sh`.
  case $0 in
    *install.sh) here=$(cd "$(dirname "$0")" && pwd); [ -f "$here/mods/file-transfer/main.js" ] && return 0 ;;
  esac
  command -v curl >/dev/null || fail "needs curl"
  command -v tar >/dev/null || fail "needs tar"
  repo=${HERDR_FILES_REPO:-8link/herdr-files} ref=${HERDR_FILES_REF:-main}
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  echo "Downloading $repo ($ref)..."
  curl -fsSL "https://codeload.github.com/$repo/tar.gz/$ref" -o "$tmp/files.tar.gz" || fail "cannot download $repo ($ref)"
  # GitHub puts the commit into the archive.
  version=$(python3 -c 'import re,sys,tarfile; v = tarfile.open(sys.argv[1]).pax_headers.get("comment", ""); print(v if re.fullmatch("[0-9a-f]{40}", v) else "")' "$tmp/files.tar.gz") || fail "the download is damaged; try again"
  mkdir "$tmp/files"
  tar -xzf "$tmp/files.tar.gz" -C "$tmp/files" --strip-components 1 || fail "the download is damaged; try again"
  here=$tmp/files
  [ -f "$here/mods/file-transfer/main.js" ] && [ -f "$here/install/tab-bar.json" ] || fail "the download is not complete; try again"
}

# add check|patch FILE PART...: whether the parts (files in install/) can be added to FILE; adds them.
add() {
  python3 - "$here/install" "$@" <<'PY'
import json, os, sys, tempfile
folder, what, path, *buttons = sys.argv[1:]
try: code = open(path, encoding="utf-8").read()
except OSError: sys.exit(1)
for change in [c for b in buttons for c in json.load(open(os.path.join(folder, b + ".json"), encoding="utf-8"))]:
    if code.count(change["old"]) != 1: sys.exit(1)
    code = code.replace(change["old"], change["new"])
if what == "patch":
    fd, new = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".herdr-files-")
    with open(fd, "w", encoding="utf-8") as f: f.write(code)
    os.chmod(new, 0o644)
    os.replace(new, path)
PY
}

# A commit as people know it.
short() { if [ "$1" ]; then printf %.7s "$1"; else echo "an older version"; fi; }

# The menu's own code, which the sidebar has to have beside it.
menu_files() { cp "$here/mods/herdr-files-disk/workspace.js" "$here/mods/herdr-files-disk/space-menu.js" "$home/mods/$side/"; }

# The buttons' own code, which the tab bar has to have beside it.
button_files() { cp "$here/mods/herdr-files-disk/disk.js" "$here/mods/herdr-files-disk/disk-button.js" "$here/mods/herdr-files-disk/workspace.js" "$here/mods/herdr-files-agents/agents.js" "$here/mods/herdr-files-agents/agents-button.js" "$here/mods/herdr-files-update/versions.js" "$here/mods/herdr-files-update/updates-button.js" "$home/mods/$bar/"; }

install() {
  version=
  find_files
  old=$(cat "$home/mods/file-transfer/version" 2>/dev/null) || old=
  if [ "$update" ] && [ "$version" ]; then
    if [ "$old" = "$version" ]; then
      echo "No update: you already have the newest version ($(short "$version"))."
      return
    fi
    echo "Updating from $(short "$old") to $(short "$version")..."
  fi
  # Written again at the end, so that a run cut short is not taken for a finished one.
  rm -f -- "$home/mods/file-transfer/version"
  layout=$(current_layout)
  case $layout in *-herdr-files) new=$layout ;; *) new=$layout-herdr-files ;; esac
  # Only ever change copies this script made.
  if [ -d "$home/mods/$bar" ] && ! grep -q 'mod: "file-transfer"' "$home/mods/$bar/main.js"; then
    fail "$home/mods/$bar exists but is not from this installer (or a run was interrupted). Rename or delete it, then run this again"
  fi
  if [ -d "$home/mods/$side" ] && ! { grep -q 'space-menu.js' "$home/mods/$side/menus.js" && grep -q 'height: 400' "$home/mods/$side/spaces.js"; } 2>/dev/null; then
    fail "$home/mods/$side exists but is not from this installer (or a run was interrupted). Rename or delete it, then run this again"
  fi
  if [ -f "$home/layouts/$new.json" ] && ! grep -q '"file-transfer-menu"' "$home/layouts/$new.json"; then
    fail "$home/layouts/$new.json exists but is not from this installer (or a run was interrupted). Rename or delete it, then run this again"
  fi

  for m in file-transfer file-transfer-menu herdr-files-disk herdr-files-update herdr-files-agents; do
    mkdir -p "$home/mods/$m"
    cp "$here/mods/$m"/* "$home/mods/$m/"
    herdr check "$home/mods/$m" >/dev/null 2>&1 || fail "$m does not load; run: $app check $home/mods/$m"
  done

  # Checked before copying: a copy that cannot get the buttons is of no use.
  button=1
  if [ ! -d "$home/mods/$bar" ] && ! add check "$home/mods/sheet-tabs/main.js" tab-bar disk-button agents-button updates-button; then
    button=
    echo "This Herdr version's tab bar is different, so there are no Transfer, Disk, Agents and Updates buttons. Use the right-click menu or the command palette."
  elif [ ! -d "$home/mods/$bar" ]; then
    herdr do mod.clone --name sheet-tabs --as "$bar" >/dev/null || fail "cannot copy Herdr's tab bar"
    wait_for "$home/mods/$bar/main.js"
    button_files
    add patch "$home/mods/$bar/main.js" tab-bar disk-button agents-button updates-button || fail "cannot add the buttons; delete $home/mods/$bar, then run this again"
  else
    # Copies made before the window could be resized give it a fixed size.
    python3 - "$home/mods/$bar/main.js" <<'PY' || fail "cannot update $home/mods/$bar/main.js"
import os, sys, tempfile
path = sys.argv[1]
code = open(path, encoding="utf-8", newline="").read()
now = code.replace('mod: "file-transfer", kind: "window", width: 560, height: 560 }', 'mod: "file-transfer", kind: "window" }')
if now != code:
    fd, new = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".herdr-files-")
    with open(fd, "w", encoding="utf-8", newline="") as f: f.write(now)
    os.chmod(new, 0o644)
    os.replace(new, path)
PY
    button_files
    # Copies made before there was a Disk button.
    grep -q 'disk-button.js' "$home/mods/$bar/main.js" || add patch "$home/mods/$bar/main.js" disk-button ||
      echo "Your copy of the tab bar was changed, so there is no Disk button. To get it, uninstall and install again."
    # And before there was an Agents button.
    grep -q 'agents-button.js' "$home/mods/$bar/main.js" || add patch "$home/mods/$bar/main.js" agents-button ||
      echo "Your copy of the tab bar was changed, so there is no Agents button. To get it, uninstall and install again."
    # And before the Updates button was here instead of in the Transfer window.
    grep -q 'updates-button.js' "$home/mods/$bar/main.js" || add patch "$home/mods/$bar/main.js" updates-button ||
      echo "Your copy of the tab bar was changed, so there is no Updates button. To get it, uninstall and install again."
  fi

  # The sidebar's list of spaces, with a few more items in its right-click menu.
  menu=1
  if [ -d "$home/mods/$side" ]; then menu_files
  elif add check "$home/mods/sheet-side/menus.js" space-menu && add check "$home/mods/sheet-side/spaces.js" space-menu-size; then
    herdr do mod.clone --name sheet-side --as "$side" >/dev/null || fail "cannot copy Herdr's sidebar"
    wait_for "$home/mods/$side/mod.json"
    menu_files
    { add patch "$home/mods/$side/menus.js" space-menu && add patch "$home/mods/$side/spaces.js" space-menu-size; } || fail "cannot change the menu of the spaces; delete $home/mods/$side, then run this again"
  else
    menu=
    echo "This Herdr version's sidebar is different, so the right-click menu of a space stays as it is."
  fi
  if [ "$menu" ] && ! herdr check "$home/mods/$side" >/dev/null 2>&1; then
    menu=
    echo "The copy of the sidebar does not load, so Herdr's own is used."
  fi

  if [ ! -f "$home/layouts/$new.json" ]; then
    herdr do layout.clone "$(python3 -c 'import json,sys; print(json.dumps({"name": sys.argv[1], "as": sys.argv[2]}))' "$layout" "$new")" >/dev/null || fail "cannot copy the layout $layout"
    wait_for "$home/layouts/$new.json"
  fi

  python3 - "$home/layouts/$new.json" "$bar" "$button" "$side" "$menu" <<'PY' || exit 1
import json, os, sys, tempfile
layout_file, bar, button, side, menu = sys.argv[1:]

def save(path, text):
    fd, new = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".herdr-files-")
    with open(fd, "w", encoding="utf-8") as f: f.write(text)
    os.chmod(new, 0o644)
    os.replace(new, path)

layout = json.load(open(layout_file, encoding="utf-8"))
found = 0
def walk(node):
    global found
    if isinstance(node, dict):
        if node.get("mod") in ("sheet-tabs", bar):
            node["mod"] = bar if button else "sheet-tabs"; found += 1
        # Only the list of spaces: the sidebar's other parts stay Herdr's own.
        if node.get("mod") in ("sheet-side", side) and (node.get("props") or {}).get("part") == "spaces":
            node["mod"] = side if menu else "sheet-side"
        for value in node.values(): walk(value)
    elif isinstance(node, list):
        for value in node: walk(value)
walk(layout)
layout["terminal_menu"] = "file-transfer-menu"
save(layout_file, json.dumps(layout, indent=2, ensure_ascii=False) + "\n")
if not found: print("Your layout does not use Herdr's standard tab bar, so there is no button. Use the right-click menu or the command palette.")
PY
  [ -z "$button" ] || herdr check "$home/mods/$bar" >/dev/null 2>&1 || fail "the tab bar copy does not load; switch back to layout $layout in Settings"
  # Not when it is on already: that would close open windows, such as the Updates window.
  [ "$layout" = "$new" ] || switch_to "$new" || fail "cannot switch to layout $new; pick it in Settings"
  [ -z "$version" ] || printf '%s\n' "$version" > "$home/mods/file-transfer/version"
  [ -z "$update" ] || { echo "Updated to $(short "$version")."; return; }
  echo "Done. Layout \"$new\" is on. Click a terminal, then Transfer or Disk."
}

uninstall() {
  layout=$(current_layout)
  case $layout in *-herdr-files)
    layout=${layout%-herdr-files}
    switch_to "$layout" || fail "cannot switch to layout $layout; pick another in Settings, then run this again"
    i=0
    while [ "$(current_layout)" != "$layout" ]; do i=$((i+1)); [ $i -gt 30 ] && fail "Herdr stayed on its layout; pick another in Settings, then run this again"; sleep 0.1; done ;;
  esac
  for f in "$home"/layouts/*-herdr-files.json; do
    if [ -f "$f" ] && grep -q '"file-transfer-menu"' "$f"; then rm -f -- "$f"; fi
  done
  # A layout of your own that uses the mods would break without them.
  for f in "$home"/layouts/*.json; do
    if [ -f "$f" ] && grep -Eq '"(file-transfer|file-transfer-menu|herdr-files-disk|herdr-files-update|herdr-files-agents|sheet-tabs-herdr-files|sheet-side-herdr-files)"' "$f"; then
      fail "$f uses these mods, so they were kept. Change it, then run this again"
    fi
  done
  if [ -f "$home/mods/$bar/main.js" ] && grep -q 'mod: "file-transfer"' "$home/mods/$bar/main.js"; then rm -rf -- "$home/mods/$bar"; fi
  if grep -q 'space-menu.js' "$home/mods/$side/menus.js" 2>/dev/null; then rm -rf -- "$home/mods/$side"; fi
  rm -rf -- "$home/mods/file-transfer" "$home/mods/file-transfer-menu" "$home/mods/herdr-files-disk" "$home/mods/herdr-files-update" "$home/mods/herdr-files-agents"
  echo "herdr-files is uninstalled. Layout \"$layout\" is on."
}

# All in functions, so that a download cut short runs nothing.
main() {
  app=${HERDR_APP:-herdr-app}
  home=${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}
  bar=sheet-tabs-herdr-files side=sheet-side-herdr-files
  if ! command -v "$app" >/dev/null; then
    [ -x "$HOME/.local/bin/herdr-app" ] || case $(uname -r) in
      *[Mm]icrosoft*) fail "the Herdr app is not installed in this WSL distribution. If you use the Windows app, run install.ps1 in PowerShell on Windows instead" ;;
      *) fail "herdr-app is not in PATH" ;;
    esac
    app=$HOME/.local/bin/herdr-app
  fi
  command -v python3 >/dev/null || fail "needs python3"
  [ -d "$home/mods" ] || fail "no Herdr app folder at $home. Open Herdr once, then run this again"
  update=
  case ${1:-} in
    "") install ;;
    --update) update=1; install ;;
    --uninstall) uninstall ;;
    *) fail "unknown option $1 (there are --update and --uninstall)" ;;
  esac
}
main "$@"
