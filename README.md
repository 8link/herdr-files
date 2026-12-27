# herdr-files

Send files to, and download files from, the SSH machine a [Herdr](https://github.com/herdrdev/herdr-app) terminal runs on.
No separate SFTP program, no retyping `scp` paths: the window opens in the folder your terminal is in.

![The transfer window over a remote terminal](docs/screenshot.png)

- Browse the remote folder, sorted by name, date or size, pick files and download them, or send files from your computer.
- Drop files on the window to send them.
- Right-click a file to preview, download, rename or delete it; right-click a folder to open, rename or delete it.
- See progress per file, and stop at any time.
- Existing files are replaced only after you say so. A failed or stopped copy leaves nothing under the real name.

It is an add-on for the Herdr desktop app and is not made by the Herdr team.

## Install

Do this on the computer where you use the Herdr app, **with the app open**.

**Linux, macOS, and the Linux app inside WSL**

```sh
curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh
```

**Windows** (PowerShell), also when the app runs its terminals in WSL

```powershell
irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1 | iex
```

Run the same command again to update. Both commands download and run code: read
[install.sh](install.sh) or [install.ps1](install.ps1) first if you prefer, or clone this repository and run the script from there.

## Use

Click a terminal on the remote machine, then do one of these:

- Click **Transfer**, next to Files in the tab bar.
- Right-click the terminal and choose **Send files…** or **Download files…**.
- Open the command palette (Ctrl+Shift+P, Cmd+Shift+P on macOS) and choose **Transfer files**.

Drag the window by its background to move it, and by its right or bottom edge or the corner to resize it. It opens at that size next time.

In the window, click files to select them. Right-clicking a selected file offers Download and Delete for all the selected ones.

**Preview** copies the file to a temporary folder and opens it with your computer's own app for that type. The copy is
read-only: changes to it don't go back to the server. Scripts open in a text editor on Windows and macOS, and programs, installers and shortcuts
(`.exe`, `.msi`, `.lnk`, `.desktop`…) are not opened at all. In WSL, Windows opens the file. Copies older than a day are
deleted at the next preview.

**Delete** asks first, but there is no trash on the server: what is deleted is gone.

## What you need

- The remote machine added to Herdr over SSH (`hc machine ls` lists it), not with `--via`.
- `ssh` to it working without a password prompt, with a key. Test it with `ssh -o BatchMode=yes USER@SERVER true`.
- `scp` on your computer. Windows 10 and 11 have it as the OpenSSH Client optional feature;
  the `scp` that comes with Git takes `C:` for a server name, so Windows' own has to come first in PATH.
- A remote machine with Linux or macOS.
- `xdg-open` (package `xdg-utils`) for Preview on Linux outside WSL.
- `python3` for `install.sh`. `install.ps1` needs nothing more.

## Which systems

| Where the Herdr app runs | Files you send come from | Install with |
| --- | --- | --- |
| Linux | that computer | `install.sh` |
| macOS | that computer | `install.sh` |
| Linux app inside WSL (WSLg) | the distribution; Windows drives under `/mnt` | `install.sh`, in WSL |
| Windows | that computer | `install.ps1` |
| Windows, with a WSL distribution chosen in Settings → Machines | Windows drives and that distribution | `install.ps1`, on Windows |

In the last case `scp` runs inside the distribution, so the SSH key and `~/.ssh/config` have to be there, not only in Windows.

**Tested:** the window, both installers and both directions with Herdr 0.1.21 on Linux (`install.ps1` with PowerShell 7).
Native Windows, Windows' WSL mode and macOS are written for but have not been tried on real machines yet. Please open an issue if something is off.

## What the installer changes

Everything is in Herdr's own folder, `~/.config/herdr-app` (on Windows too):

- `mods/file-transfer`: the window.
- `mods/file-transfer-menu`: the terminal's right-click menu with the two items added.
- `mods/sheet-tabs-herdr-files`: a copy of Herdr's tab bar with the Transfer button.
- `layouts/<your layout>-herdr-files.json`: a copy of your layout that uses these. It is switched on.

Your own layout is not changed; switch back to it in Settings at any time.

The copied tab bar, menu and layout don't follow Herdr's updates. To rebuild them, uninstall and install again.
If a new Herdr version has a different tab bar, the installer says so and leaves the button out; the right-click menu and the command palette still work.

For only the window and the command palette entry, copy `mods/file-transfer` into Herdr's `mods` folder and skip the installer.

## Uninstall

With the app open. This switches back to your own layout and removes the four items above.

```sh
curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh -s -- --uninstall
```

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1))) -Uninstall
```

## Good to know

- Only files can be sent and downloaded. Pack folders first, for example as a `.zip` or `.tar.gz`.
- Choosing Transfer files in the palette again closes its window and stops a running copy.
- After you confirm Replace, the file there when the copy ends is replaced, even if another program changed it
  meanwhile. On disks without hard links (exFAT), a file created in the very last moment can be replaced unasked.
- On Linux, apps installed as snaps can't read `/tmp`, so they may fail to open a preview.
- Quitting the app during a copy can leave a `.herdr-part-…` folder next to the destination, and `scp` may
  run on into that folder until it is done. Delete the folder afterwards.
- On Linux, WSL included, the window browses your computer itself instead of opening a system dialog.

## How it works

The window is a Herdr mod in JavaScript. It lists remote folders through Herdr's own connection and copies with `scp`
in a background `hc` terminal. Each file lands in a private temporary folder beside its destination and is renamed once
it is complete. `scp` never sees remote paths as you typed them, only links under plain names, so spaces, quotes and
other odd characters in file names are safe.

## Development

`npm test` runs real `scp` through a temporary SSH server on localhost. It needs `hc`, `sshd` and Node 20 or newer, on Linux or macOS.

From a checkout, `sh install.sh` or `.\install.ps1` installs the files beside it. To install a branch, tag or commit from GitHub,
set `HERDR_FILES_REF`; to install from a fork, set `HERDR_FILES_REPO` to `owner/name`.

## License

[Apache-2.0](LICENSE). The right-click menu is based on the one in [herdr-app](https://github.com/herdrdev/herdr-app), also Apache-2.0.
