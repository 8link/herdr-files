# herdr-files

> **You need Herdr for this.** herdr-files is an add-on for [Herdr](https://herdr.dev), a free desktop app for terminals and AI agents.
> It does not work on its own. Get Herdr first: [github.com/herdrdev/herdr-app](https://github.com/herdrdev/herdr-app#install).
> herdr-files is not made by the Herdr team.

Copy files between your computer and the SSH server your Herdr terminal is on.
The window opens in the terminal's folder. For a terminal on your own computer it shows your own files.

![The transfer window with two folders ticked](docs/screenshot.png)

- Send and download files and whole folders, with a progress bar.
- See how full the server's disks are, and which folders take the space.
- View images, Markdown and text in a window of their own, with a double-click.
- Preview a remote file in your own apps, also straight from a path in the terminal.
- See which AI agents are on the server, edit the instructions they start with, look at their skills, hooks and used limits, and connect them to each other.
- Keep notes for each space, and prompts you use often, and put them into any terminal or agent.
- Rename and delete files and folders, make new folders, or copy paths.
- Type or paste a path to go straight to a folder or file.
- Sort by name, date or size.
- Keep Transfer, Disk, Agents or Drawer as a floating window, or dock it on the right, beside Herdr's Files and Changes.

## Install

[Install Herdr](https://github.com/herdrdev/herdr-app#install) if you don't have it. Then do this on the computer where you use it, **with the app open**.

**Linux, macOS, and the Linux app inside WSL**

```sh
curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh
```

**Windows** (PowerShell), also when the app runs its terminals in WSL

```powershell
irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1 | iex
```

**Updates** in the tab bar gets the newest version later, see [Updates](#updates). Or run the same command again. To read the script first: [install.sh](install.sh), [install.ps1](install.ps1).

## Use

Click a terminal, then **Transfer** in the tab bar. Or right-click the terminal and choose **Send files…** or
**Download files…**, or pick **Transfer files** in the command palette (Ctrl+Shift+P, Cmd+Shift+P on macOS).

| To | Do this |
| --- | --- |
| Open a folder | Double-click it. A single click selects it, as with files. `..` goes one folder up, **Home** to the workspace's project: where its first terminal is, or the top of that git repository. |
| Go back and forward | The side buttons of the mouse, as in a browser. With nothing to go back to, back opens the folder above. |
| View a file | Double-click it. Its [icon](#file-icons) tells whether that works. |
| Go to a path | Click the address (or Ctrl+L), type or paste the path, press Enter. A file opens as a preview. |
| Download | Tick files and folders, then **Download**. Or right-click one. |
| Send | Drop files and folders on the window. Or **Send…** (Windows and macOS: **Send files…**, **Send folder…**). |
| Stop a copy | **Stop**. No half-copied file is left under the real name. |
| Sort | **Name**, **Date** or **Size**; **Ascending** switches the order. |
| Move the window | Drag its background. |
| Resize the window | Drag its right or bottom edge, or the corner. |

If something with the same name is already there, you choose: skip it, keep both, or replace it. Folders are merged: files with the same name
are replaced, others stay. The sorting and window size are remembered.

### Dock on the right, or float

![Transfer docked in Herdr's right panel](docs/docked.png)

Transfer, Disk space, AI agents and Drawer open as floating windows. **Dock** at the top moves the window into Herdr's right panel, **Float** takes it out again.
A double-click on the window's top row does the same. Folder and selection stay. Each window remembers where you want it.

- The button of a docked window in the tab bar shows and hides it, as with **Files**. The panel shows one thing at a time; drag its edge for more room.
- To open a window in the other place just this once, right-click its button.
- A docked window goes with the space you are in. It waits while files are copied or a file is open for editing.
- Hiding the panel doesn't stop a copy: it goes on, and a message tells when it is done.
- Updates, the viewer and the small preview and download windows always float. In a layout without Herdr's right panel there is no **Dock**.

### Right-click menu in the terminal

![The right-click menu in the terminal, with a path selected](docs/terminal-menu.png)

**Preview**, at the top, shows when text is selected. Select a path in the output, such as `src/app.js:120` from an AI agent, right-click it and choose
Preview: the file opens on your computer. If there is no such file, a small window says **File not found** and closes by itself.

**Copy** copies the selected text. **Paste** pastes at the cursor.

**Download this file** saves the file or folder on your computer instead: choose where to, and the window closes when it is done.

- Paths are looked for from the terminal's folder, then from the top of its git repository.
- Quotes, brackets and line numbers around the path don't matter, nor does a path broken over two rows.
- If the path is a folder, the files window opens there.
- A web address, such as `http://192.168.1.20:8080`, opens in the browser on your computer. `localhost` there means your computer, not the server.
- Programs that take the whole screen, such as Grok and Claude Code in full screen, select text themselves and copy it at once. There the menu
  looks at the clipboard when it opens, and offers Preview if all of that text is on the screen. The text is not kept or sent anywhere.
  A link that shows only its name has no Preview, as its address can't be checked: click it in the program itself.
  If a program doesn't copy what you select, hold Shift while selecting.

### Right-click menu of a space

![The right-click menu of a space](docs/space-menu.png)

Right-click a space in the sidebar's **Spaces** list for **Transfer files…** (**Browse files…** on your own computer), **Disk space**,
**AI agents** and **Notes**. They are about the space you click, which need not be the one shown.

### Right-click menu in the window

![The right-click menu of a file](docs/menu.png)

- **Preview** opens a copy of the file on your computer.
- **Download** saves the file on your computer.
- **Copy path** copies the full path on the server.
- **Rename** never replaces another file.
- **Delete** asks first. There is no trash on the server, so it can't be undone.
- **New folder** makes a folder in the one shown. Right-clicking an empty place in the list offers it too.

Folders have Open, Copy path, Rename, New folder and Delete. With several ticked, Download, Copy paths and Delete work on all of them.

### Disk space

![The disk space window](docs/disk.png)

The button next to Transfer shows how much is free on the disk of your workspace. It turns red when little is left. Click it to see:

- all disks of the server, each with a bar: how much is used and how much is free,
- which folders take the space, in this workspace or on a whole disk. Choose one and press **Calculate**. It only runs when you
  press it, as a big disk can take minutes, 10 at most. Then click folders to look inside.

**Show files** opens the folder in the Transfer window. Folders your user may not read are not counted.

### Updates

![The Updates window](docs/updates.png)

**Updates** in the tab bar shows the versions of Herdr, herdr-core and herdr-files in one place. A dot on it means that one of them has a newer version.

- **Herdr** and **herdr-core** are updated by Herdr itself, as in its **Settings → Updates**. The buttons here do the same.
- **herdr-files**: the window lists what changed since your version. **Update** shows the command it will run and then what the installer says.
  It waits while files are being copied or a file in the AI agents window is not saved, and these wait while it runs.
- After an update of Herdr there may be a dot at herdr-files too: Herdr has a newer tab bar or sidebar than the copies in use, and **Update** makes them anew.
- At every start of Herdr, and then every hour, it asks GitHub for the list of versions. If Herdr's own updates are set to **Off**, it asks only when you press **Check now**.

### Files on this computer

When the terminal runs on your own computer, the window says **Files on this computer**. Its right-click menu in the terminal has
**Browse files…** instead of sending and downloading. All else works the same: preview, copy path, rename, delete, address and sorting.
Delete is final here too: files don't go to the trash.

### File icons

A **color** means that a double-click shows the file inside Herdr. Grey ones don't open there. The shape tells the type:

| Icon | Files | Double-click |
| --- | --- | --- |
| Colored picture, `M↓`, `</>`, page with lines | Image, Markdown, code, text | Shows it in the [viewer](#viewer) |
| Grey page with an arrow, note, film or picture | PDF and office documents, audio, video, images the viewer can't show | No viewer: use **Preview** |
| Grey page with a question mark | Unknown type | Shows it if it is text |
| Grey page with a cross | Archives, programs, databases and the like | Nothing to show: download it |

Point at an icon to read the same. It goes by the name and size; the file is not read for it.

### Address

While you type, matching folders and files show below. **Tab** completes the name, the arrow keys choose another one, Enter opens it.
A path can start with `/`, with `~` for your home folder on the server, or with neither, from the folder shown.

### Viewer

![A Markdown file in the viewer](docs/viewer.png)

Double-click a file to see it inside Herdr. **Preview** and **Download…** are there too.

- **Images**: JPG, PNG, GIF, BMP and WebP, up to 16 MB, which is Herdr's own limit. **Actual size** shows them unshrunk.
- **Markdown** with its formatting. Links to other files open in the same window, web links in your browser.
  Pictures inside the text may not show.
- **Text**: TXT, logs, scripts, settings and any other text. Of a long one the first 1 MB is shown (256 KB if it is saved as UTF-16).

Text and Markdown are only kept in memory. An image has to be a file for Herdr to show it, so a copy is made in
`~/.config/herdr-app/data/herdr-files-view` and deleted a few seconds later. PDF and other types have no viewer; use **Preview**.

### Preview

The file opens in your system's app for its type. The copy is read-only, and changes don't go back to the server. It is saved here:

| Herdr runs on | Folder |
| --- | --- |
| Windows, or in WSL | `%TEMP%\herdr-files-previews`, usually in `C:\Users\YOU\AppData\Local\Temp` |
| Linux | `/tmp/herdr-files-previews-…`, with your user number |
| macOS | `$TMPDIR/herdr-files-previews-…` |

- **Previews folder** in the window opens that folder. You can delete anything in it.
- Copies stay after you close the app. The next preview deletes those older than a day.
- PDF, images, audio, video and office documents open in their usual app.
- Any other text, such as scripts, settings and HTML, opens as plain text: the copy gets `.txt` added to its name. So nothing is run.
- Programs, archives and other binary files have no preview. Download them instead.

### AI agents

![The AI agents window](docs/agents.png)

**Agents** in the tab bar shows the AI agents on the active terminal's machine: those installed there, those with settings there, and those
running in Herdr. The icons next to a name mean: running now (and how many), installed, and connected to the other agents (green) or not (orange).

Click an agent to see:

- **Instructions**: the files it reads when it starts, such as `CLAUDE.md` and `AGENTS.md`, for this project and for every project. Click one to edit it, or to create it if it is not there.
- **Skills**: what each is for. Click one to read it.
- **Hooks**: the commands the agent runs by itself, and when. Only the hooks are shown from its settings, not the rest. A password written in a hook's command would be visible.
- **Usage**: how much of the account's limits is used, and when they reset. The list shows the limit closest to its end: orange from 80%, red from 95%.
- **Running**: its terminals in Herdr.

This works for Claude Code, Codex, OpenCode, Grok, Hermes, Gemini CLI and GitHub Copilot. Others, such as Cursor, Kiro, Amp, Kimi and Antigravity, are only listed.
Skills and hooks that come with Codex plugins are not shown.

**Usage** works for Claude Code, Codex, Grok and Hermes. Each is asked with its own command, which uses none of your limit; herdr-files reads no keys.
With several Claude accounts (`~/.claude`, `~/.claude-two`), each is asked separately. It asks when you open the window (at most once a minute) and when you press **Refresh**.

When you save a file, the version before goes to `~/.local/state/herdr-files/backups` on that machine (`%LOCALAPPDATA%\herdr-files\backups` on Windows).
The last 50 are kept. If something else changed the file while you edited it, the window asks which version to keep.

#### Talking to each other

Agents in Herdr can pass work to each other with `hc`, the command of herdr-core. **Talking to each other** shows whether Claude Code, Codex,
OpenCode, Grok and Hermes know that. The dot on the **Agents** button is green when all do, orange when something is missing.

**Connect** sets it up, on that machine only:

- It adds herdr-core's skill where it is missing.
- It adds a short text to the instructions Claude Code, Codex and OpenCode read in every project. The window shows it in full. Your own text there stays.
- It turns off Codex's `daemon_auto_start`. With it, all Codex terminals share one background server and Herdr takes them for a single terminal.

Then tell Claude "give this to Codex", in any language, and it sends it to the Codex of the same workspace, or starts one. Agents read their
instructions when they start, so this holds for those you start afterwards. The light shows how they are set up, not what an agent will do.

**Remove instructions** takes the text out again. Uninstalling herdr-files does not, so press it first.
To undo the Codex setting: `codex features enable daemon_auto_start`.

### Drawer: notes and prompts

![The Drawer with a prompt open](docs/drawer.png)

**Drawer** in the tab bar keeps two things, each in its own tab: **Notes** and **Prompts**. Everything is saved while you type.

**Notes** belong to a space. The list shows those of the space you are in; click its name to see another space's, or all. Notes of a closed space stay
there too, and **Move to…** below an open note takes it to the space you are in.

**Prompts** are for all spaces. Write `{{file}}`, or any other name in double braces, where something changes each time: you are asked for it before the
prompt is used. `{{folder}}`, `{{branch}}`, `{{space}}`, `{{machine}}` and `{{date}}` are filled in for you, and you can still change them.

To use a note or a prompt, choose the terminal below it. At first that is the one you were in.

| Button | What it does |
| --- | --- |
| **Insert** | Puts the text at the cursor, without Enter, so you can add to it. |
| **Send** | Puts it in and presses Enter (also Ctrl+Enter, Cmd+Enter on macOS). Only to an AI agent. If you have an unfinished message there, it waits until you send or clear it, a minute at most. |
| **Copy** | Copies it. |

- In a plain terminal every line could run as a command. So there is no **Send**, and a text of several lines is only copied: paste it yourself.
- **Insert** uses the clipboard for a moment and then puts your text back there. A copied picture is lost.
- The pin keeps an item at the top. A deleted one can be restored from **Deleted** below the list; the last 50 are kept.
- If the same item was changed in two windows at once, both versions stay.

Both are on your own computer, also for spaces on a server: `notes.json` and `prompts.json` in `~/.config/herdr-app/data/herdr-files-drawer`, up to 1 MB each.
They are plain text, so don't keep passwords there. An agent sees only what you insert or send. Uninstalling keeps them.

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
On native Windows the installer, updates and windows were tried on a GitHub Actions machine. Windows' WSL mode and macOS are written for but have not been tried yet. Please open an issue if something is off.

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

## Uninstall

With the app open. This switches back to your own layout and removes the ten items above. The backup folder and your notes and prompts stay.

```sh
curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh -s -- --uninstall
```

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1))) -Uninstall
```

## Good to know

- A folder is packed with `tar`, copied as one file and unpacked. While that runs, the packed file needs free space on both sides.
  Packing and unpacking may take 10 minutes each.
- Links in a folder stay links. Windows may refuse some of them, and names it does not allow; you are told if something is missing.
- A folder's first 1000 entries are shown.
- Choosing Transfer files in the palette again closes its window and stops a running copy.
- After you confirm Replace, the file there when the copy ends is replaced, even if another program changed it
  meanwhile. On disks without hard links (exFAT), a file created in the very last moment can be replaced unasked.
- On Linux, apps installed as snaps may fail to open a preview, as they can't read `/tmp`.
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
The Updates window then gets updates from there too.

## License

[Apache-2.0](LICENSE). The right-click menu is based on the one in [herdr-app](https://github.com/herdrdev/herdr-app), also Apache-2.0.
