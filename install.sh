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

tmp='' lock=''
clean_up() { [ -z "$tmp" ] || rm -rf -- "$tmp"; [ -z "$lock" ] || rm -rf -- "$lock"; }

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
  echo "Downloading $repo ($ref)..."
  curl -fsSL "https://codeload.github.com/$repo/tar.gz/$ref" -o "$tmp/files.tar.gz" || fail "cannot download $repo ($ref)"
  # GitHub puts the commit into the archive.
  version=$(python3 -c 'import re,sys,tarfile; v = tarfile.open(sys.argv[1]).pax_headers.get("comment", ""); print(v if re.fullmatch("[0-9a-f]{40}", v) else "")' "$tmp/files.tar.gz") || fail "the download is damaged; try again"
  mkdir "$tmp/files"
  tar -xzf "$tmp/files.tar.gz" -C "$tmp/files" --strip-components 1 || fail "the download is damaged; try again"
  here=$tmp/files
  [ -f "$here/mods/file-transfer/main.js" ] && [ -f "$here/install/tab-bar.json" ] || fail "the download is not complete; try again"
}

# One installer at a time: two would write the same files.
take_lock() {
  mine=$home/herdr-files.lock
  if ! mkdir "$mine" 2>/dev/null; then
    other=$(cat "$mine/pid" 2>/dev/null) || other=
    # It may be about to write that.
    [ "$other" ] || { sleep 1; other=$(cat "$mine/pid" 2>/dev/null) || other=; }
    # After 10 minutes the number is another program's.
    if [ "$other" ] && kill -0 "$other" 2>/dev/null && [ -z "$(find "$mine" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then fail "another installer is running; wait until it is done"; fi
    # Left by one that was cut short.
    rm -rf -- "$mine"
    mkdir "$mine" || fail "cannot write to $home"
  fi
  lock=$mine
  echo $$ > "$lock/pid"
}

copies() { python3 -I "$here/install/copies.py" "$@"; }

# make_copy NAME: the copy of Herdr's NAME with our parts, new or made anew. Not where it is used until it is complete.
make_copy() {
  copy=$home/mods/$1-herdr-files
  rm -rf -- "$copy-new"
  if ! copies ready "$home" "$1"; then
    [ -d "$copy" ] || return 1
    echo "This Herdr version's $1 is different, so your copy of the one before stays."
    copies keep "$home" "$1" || fail "cannot write to $copy"
  else
    herdr do mod.clone --name "$1" --as "$1-herdr-files-new" >/dev/null || fail "cannot copy Herdr's $1"
    wait_for "$copy-new/mod.json"
    copies finish "$home" "$1" || fail "cannot make $copy; run this again"
  fi
  herdr check "$copy" >/dev/null 2>&1 || { echo "The copy of $1 does not load."; return 1; }
}

# A commit as people know it.
short() { if [ "$1" ]; then printf %.7s "$1"; else echo "an older version"; fi; }

install() {
  version=
  find_files
  old=$(cat "$home/mods/file-transfer/version" 2>/dev/null) || old=
  if [ "$update" ] && [ "$version" ]; then
    if [ "$old" != "$version" ]; then echo "Updating from $(short "$old") to $(short "$version")..."
    elif copies stale "$home"; then echo "Herdr's tab bar or sidebar has changed. Making the copies of them anew..."
    else
      echo "No update: you already have the newest version ($(short "$version"))."
      return
    fi
  fi
  # Written again at the end, so that a run cut short is not taken for a finished one.
  rm -f -- "$home/mods/file-transfer/version"
  layout=$(current_layout)
  case $layout in *-herdr-files) new=$layout ;; *) new=$layout-herdr-files ;; esac
  for m in herdr-files-dock file-transfer file-transfer-menu herdr-files-disk herdr-files-update herdr-files-agents herdr-files-drawer; do
    mkdir -p "$home/mods/$m"
    # First: the others use it.
    cp "$here/mods/herdr-files-dock/dock.js" "$home/mods/$m/"
    cp "$here/mods/$m"/* "$home/mods/$m/"
    herdr check "$home/mods/$m" >/dev/null 2>&1 || fail "$m does not load; run: $app check $home/mods/$m"
  done

  bar=1 side=1
  make_copy sheet-tabs || { bar=; echo "So Herdr's own tab bar is used, without the Transfer, Disk, Agents, Drawer and Updates buttons. Use the right-click menu or the command palette."; }
  # The sidebar's list of spaces, with a few more items in its right-click menu.
  make_copy sheet-side || { side=; echo "So the right-click menu of a space stays as it is."; }

  if [ ! -f "$home/layouts/$new.json" ]; then
    herdr do layout.clone "$(python3 -c 'import json,sys; print(json.dumps({"name": sys.argv[1], "as": sys.argv[2]}))' "$layout" "$new")" >/dev/null || fail "cannot copy the layout $layout"
    wait_for "$home/layouts/$new.json"
  fi

  copies layout "$home/layouts/$new.json" "$bar" "$side" || fail "cannot change $home/layouts/$new.json"
  # Not when it is on already: that would close open windows, such as the Updates window.
  [ "$layout" = "$new" ] || switch_to "$new" || fail "cannot switch to layout $new; pick it in Settings"
  # For updates from the same place.
  if [ "$version" ] && [ "$repo $ref" != "8link/herdr-files main" ]; then printf '%s\n' "$repo $ref" > "$home/mods/file-transfer/source"
  else rm -f -- "$home/mods/file-transfer/source"; fi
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
    if [ -f "$f" ] && grep -Eq '"(file-transfer|file-transfer-menu|herdr-files-dock|herdr-files-disk|herdr-files-update|herdr-files-agents|herdr-files-drawer|sheet-tabs-herdr-files|sheet-side-herdr-files)"' "$f"; then
      fail "$f uses these mods, so they were kept. Change it, then run this again"
    fi
  done
  for copy in "$home/mods/sheet-tabs-herdr-files" "$home/mods/sheet-side-herdr-files"; do
    rm -rf -- "$copy-new"
    if [ -f "$copy/herdr-files.json" ] || grep -q 'mod: "file-transfer"' "$copy/main.js" 2>/dev/null || grep -q 'space-menu.js' "$copy/menus.js" 2>/dev/null; then rm -rf -- "$copy"; fi
  done
  rm -rf -- "$home/mods/file-transfer" "$home/mods/file-transfer-menu" "$home/mods/herdr-files-dock" "$home/mods/herdr-files-disk" "$home/mods/herdr-files-update" "$home/mods/herdr-files-agents" "$home/mods/herdr-files-drawer"
  echo "herdr-files is uninstalled. Layout \"$layout\" is on."
}

# All in functions, so that a download cut short runs nothing.
main() {
  app=${HERDR_APP:-herdr-app}
  home=${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}
  if ! command -v "$app" >/dev/null; then
    [ -x "$HOME/.local/bin/herdr-app" ] || case $(uname -r) in
      *[Mm]icrosoft*) fail "the Herdr app is not installed in this WSL distribution. If you use the Windows app, run install.ps1 in PowerShell on Windows instead" ;;
      *) fail "herdr-app is not in PATH" ;;
    esac
    app=$HOME/.local/bin/herdr-app
  fi
  command -v python3 >/dev/null || fail "needs python3"
  [ -d "$home/mods" ] || fail "no Herdr app folder at $home. Open Herdr once, then run this again"
  trap clean_up EXIT
  trap 'exit 1' HUP INT TERM
  update=
  case ${1:-} in
    "") take_lock; install ;;
    --update) update=1; take_lock; install ;;
    --uninstall) take_lock; uninstall ;;
    *) fail "unknown option $1 (there are --update and --uninstall)" ;;
  esac
}
main "$@"
