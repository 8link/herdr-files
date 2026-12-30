# Installation and updates

[← herdr-files](../README.md)

[Install commands](../README.md#install) · [Compatibility](../README.md#compatibility) · [Uninstall](#uninstall)

## Requirements for SSH transfers

- The remote machine added to Herdr over SSH (`hc machine ls` lists it), not with `--via`.
- `ssh` to it working without a password prompt, with a key. Test it with `ssh -o BatchMode=yes USER@SERVER true`.
- `scp` on your computer. Windows 10 and 11 have it as the OpenSSH Client optional feature;
  the `scp` that comes with Git takes `C:` for a server name, so Windows' own has to come first in PATH.
- A remote machine with Linux or macOS.
- `xdg-open` (package `xdg-utils`) for Preview on Linux outside WSL.

## Installer requirements

Use Python 3, curl and tar for the shell installer. On Windows, use PowerShell.

## Which systems

| Where the Herdr app runs | Files you send come from | Install with |
| --- | --- | --- |
| Linux | that computer | `install.sh` |
| macOS | that computer | `install.sh` |
| Linux app inside WSL (WSLg) | the distribution; Windows drives under `/mnt` | `install.sh`, in WSL |
| Windows | that computer | `install.ps1` |
| Windows, with a WSL distribution chosen in Settings → Machines | Windows drives and that distribution | `install.ps1`, on Windows |

In the last case `scp` runs inside the distribution, so the SSH key and `~/.ssh/config` have to be there, not only in Windows.

## What the installer changes

Everything is in Herdr's own folder, `~/.config/herdr-app` (on Windows too):

- `mods/file-transfer`: the window.
- `mods/herdr-files-disk`: the disk space window.
- `mods/herdr-files-update`: the Updates window.
- `mods/herdr-files-agents`: the AI agents window.
- `mods/herdr-files-drawer`: the Drawer window.
- `mods/herdr-files-dock`: what docks the windows, and the right-click menu of their buttons.
- `mods/file-transfer-menu`: the terminal's right-click menu with file transfer and Preview added.
- `mods/sheet-tabs-herdr-files`: a copy of Herdr's tab bar with the Transfer, Disk, Agents, Drawer and Updates buttons.
- `mods/sheet-side-herdr-files`: a copy of Herdr's sidebar with more items in the menu of a space. Only the **Spaces** list uses it.
- `layouts/<your layout>-herdr-files.json`: a copy of your layout that uses these, with our windows in its right panel. It is switched on.

Your own layout is not changed; switch back to it in Settings at any time.

Herdr doesn't update the copied tab bar and sidebar. After an update of Herdr, **Update** in the Updates window or the installer makes them anew.

- If you changed such a copy yourself, it stays as it is, and the installer says so. For a new one, uninstall and install again.
- A copy made before the installer kept notes about it is saved in `~/.config/herdr-app/herdr-files-backup` first, if it differs.
- If our buttons don't fit into a new Herdr's tab bar or sidebar, the copy of the one before stays. Without one, Herdr's own is used; the right-click menu and the command palette still work.
- An installation that was cut short is completed by running the installer again. Only one can run at a time.
- The copied menu and layout don't follow Herdr's updates. To make the layout anew, uninstall and install again.

For only the window and the command palette entry, copy `mods/file-transfer` and `mods/herdr-files-dock` into Herdr's `mods` folder, and `dock.js` from the second into the first. Skip the installer.

## Updates

![The Updates window](updates.png)

**Updates** in the tab bar shows the versions of Herdr, herdr-core and herdr-files in one place. A dot on it means that one of them has a newer version.

- **Herdr** and **herdr-core** are updated by Herdr itself, as in its **Settings → Updates**. The buttons here do the same.
- **herdr-files**: the window lists what changed since your version. **Update** shows the command it will run and then what the installer says.
  It waits while files are being copied or a file in the AI agents window is not saved, and these wait while it runs.
- After an update of Herdr there may be a dot at herdr-files too: Herdr has a newer tab bar or sidebar than the copies in use, and **Update** makes them anew.
- At every start of Herdr, and then every hour, it asks GitHub for the list of versions. If Herdr's own updates are set to **Off**, it asks only when you press **Check now**.

## Uninstall

With the app open. This switches back to your own layout and removes the installed mods and layout. The backup folder and your notes and prompts stay.

```sh
curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh -s -- --uninstall
```

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1))) -Uninstall
```

## Installing from a checkout

From a checkout, `sh install.sh` or `.\install.ps1` installs the files beside it. To install a branch, tag or commit from GitHub,
set `HERDR_FILES_REF`; to install from a fork, set `HERDR_FILES_REPO` to `owner/name`.
The Updates window then gets updates from there too.
