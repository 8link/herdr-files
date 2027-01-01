# herdr-files

**Six tools for [Herdr](https://herdr.dev), the desktop app for terminals and AI agents: files, previews, disk space, AI agents, notes and prompts, and updates.**

They work with the project and machine of the terminal you are in, on your own computer or on a server over SSH.

![Transfer with two panels: a folder is dragged to the server, then a photo is moved back with the right button](docs/demo.gif)

| Tool | What it does |
| --- | --- |
| 📁 **[Transfer](#transfer-files-here-and-on-the-server)** | Browse, send, download, rename and delete files and whole folders. |
| 👁 **[Viewer and Preview](#viewer-and-preview)** | Read Markdown, code, logs and images in Herdr. Open a path from the terminal with a right-click. |
| 🤖 **[Agents](#agents)** | See the AI agents on a machine. Edit their instructions, look at skills, hooks and used limits, and let them pass work to each other. |
| 🗒 **[Drawer](#drawer-notes-and-prompts)** | Keep notes for each project and prompts to use again. Put them into any terminal or send them to an agent. |
| 💽 **[Disk](#disk)** | See how full the disks are and which folders take the space. |
| 🔄 **[Updates](#updates)** | Versions of Herdr, herdr-core and herdr-files in one place. |

| Transfer | Agents |
| --- | --- |
| <a href="docs/screenshot.png"><img src="docs/screenshot.png" alt="Transfer with two folders of a server selected" width="420"></a> | <a href="docs/agents.png"><img src="docs/agents.png" alt="AI agents on a server, with the instruction files of Claude Code" width="420"></a> |
| **Drawer** | **Disk** |
| <a href="docs/drawer.png"><img src="docs/drawer.png" alt="Drawer with a reusable prompt open" width="420"></a> | <a href="docs/disk.png"><img src="docs/disk.png" alt="Disk space of a server and the largest folders of a project" width="420"></a> |

You need Herdr: herdr-files is an add-on and does not work on its own. It is open source and not made by the Herdr team.

[Install](#install) · [What each tool does](#transfer-files-here-and-on-the-server) · [Compatibility](#compatibility) · [Privacy](#privacy-and-file-safety) · [Uninstall](#uninstall)

## Install

[Install Herdr](https://github.com/herdrdev/herdr-app#install) and **keep the app open**. Run the command on the computer running the app. The installer activates a copy of your layout. You can switch back in Settings.

**Linux, macOS or the Linux app inside WSL** · Requires Python 3, curl and tar.

```sh
curl -fsSL https://raw.githubusercontent.com/8link/herdr-files/main/install.sh | sh
```

**Windows** · Run in Windows PowerShell, including when Herdr runs terminals in WSL.

```powershell
irm https://raw.githubusercontent.com/8link/herdr-files/main/install.ps1 | iex
```

[Review install.sh](install.sh) · [Review install.ps1](install.ps1) · [What the installer changes](docs/installation.md#what-the-installer-changes)

<details>
<summary>Install from a local checkout</summary>

```sh
git clone https://github.com/8link/herdr-files.git
cd herdr-files
```

Review the installer, then run `sh install.sh` on Linux or macOS, or `.\install.ps1` in Windows PowerShell. [Branches, tags and forks](docs/installation.md#installing-from-a-checkout)

</details>

After that, **Transfer**, free disk space, **Agents**, **Drawer** and **Updates** are in Herdr’s tab bar, in a frame of their own beside Herdr’s Files and Changes. Click a terminal, then one of them.

## Transfer: files here and on the server

The window opens in the folder of your terminal.

- **Send and download** files and whole folders, with a progress bar. Drop files on the window to send them.
- **Two panels:** press **Second panel** to see any two computers or folders side by side: yours, a server, or two servers. Drag files and folders across to copy them, or drag with the right button to choose copy or move.
- **Nothing is overwritten unasked.** If a name is taken, choose to skip, keep both or replace.
- **Manage files:** rename, delete, make folders, copy paths, sort by name, date or size.
- **Get around fast:** type a path with completion, or use the back and forward buttons of your mouse.
- **Works locally too.** For a terminal on your own computer it shows your own files.

[All about files](docs/files.md)

## Viewer and Preview

<img src="docs/terminal-menu.png" alt="The right-click menu in the terminal, with a path selected" width="840">

**From the terminal:** an agent prints `src/app.js:120` or the path of a screenshot. Select it and right-click:

- **Preview** opens the file on your computer. A web address opens in your browser.
- **Download this file** saves it where you choose.
- **Save as note…** and **Save as prompt…** keep the selected text in Drawer.

**In Transfer:** double-click Markdown, source code, a log or an image to see it inside Herdr. **Preview** opens a read-only copy of a PDF, office document, audio or video in your usual app.

[Viewer and Preview](docs/preview.md) · [Terminal menu](docs/files.md#right-click-menu-in-the-terminal)

## Agents

All AI agents on the machine of your terminal: installed there, or running in Herdr.

- **Instructions:** edit `CLAUDE.md`, `AGENTS.md` and others, for this project or for all. The version before is kept.
- **Skills and hooks:** see what each agent can do, and what it runs by itself.
- **Usage:** all agents' limits in one place, how much is used and when it resets, for Claude Code, Codex, Grok and Hermes, and the tokens Codex used each day. Several Claude accounts are shown separately. No keys are read.
- **Talking to each other:** press **Connect**, then tell Claude “give this to Codex”, and it does. Works with Claude Code, Codex, OpenCode, Grok, Hermes and Pi.

Gemini CLI and GitHub Copilot are supported too. Others, such as Cursor and Amp, are only listed.

[All about Agents](docs/agents.md)

## Drawer: notes and prompts

<img src="docs/notes.png" alt="Local and project notes of a space in one list" width="840">

- **Notes** belong to a space. Keep them **Local**, only on your computer, or in the **Project** as Markdown files that agents can read and edit too.
- **Prompts** work everywhere. Write `{{file}}` where something changes, and you are asked for it. `{{branch}}`, `{{folder}}` and others are filled in for you.
- **Insert** puts the text into any terminal. **Send** gives it straight to an AI agent.
- **Move or copy** notes between projects, or between Local and Project.
- **Export and import** Local notes and prompts, as a backup or for another computer.

Everything is saved while you type, and deleted items can be restored.

[All about Drawer](docs/drawer.md)

## Disk

The tab bar always shows how much space is free, in red when little is left. Click it for all disks of the machine. Press **Calculate** to see which folders of a project or a disk take the space, click through them, and open one in Transfer.

[All about Disk](docs/disk.md)

## Updates

<img src="docs/updates.png" alt="Versions of Herdr, herdr-core and herdr-files, with the list of changes" width="840">

A dot on **Updates** means that Herdr, herdr-core or herdr-files has a newer version. See what changed in herdr-files, then update it with one button.

[All about Updates](docs/installation.md#updates)

## Float or dock

<img src="docs/docked.png" alt="Transfer docked in Herdr’s right panel, beside the terminal" width="840">

Transfer, Disk, Agents and Drawer open as floating windows. Float as many as you like at once, or press **Dock** to put one into Herdr’s right panel, beside your terminal. Docked tools take turns there. Each opens where you left it. Drag the right or bottom edge or the corner of a floating window to resize it. It keeps that size. Right-click a [space in the sidebar](docs/files.md#right-click-menu-of-a-space) to open them for another project.

## Compatibility

For remote transfers, add a **Linux or macOS** machine to Herdr over SSH. You need `scp` and key-based SSH access without a password prompt. Connections added with `--via` are unsupported for transfers. [Check your SSH setup](docs/installation.md#requirements-for-ssh-transfers)

| Herdr app | Installer | Tested |
| --- | --- | --- |
| Linux | `install.sh` | Both transfer directions and both installers with Herdr 0.1.21, including PowerShell 7 |
| Windows | `install.ps1` | In daily use. Also checked on a GitHub Actions machine: installer, updates, windows, copying and moving to and from a server and between disks |
| Windows with WSL terminals | `install.ps1` on Windows | Used by the author |
| Linux inside WSL (WSLg) | `install.sh` inside WSL | Not tried yet |
| macOS | `install.sh` | Checked on a GitHub Actions machine with Apple Silicon: installer, uninstalling, windows, sending over SSH, and the test suite with copying and moving both ways |

If the Windows app runs terminals in WSL, set up SSH and `scp` inside that distribution.

## Privacy and file safety

- Transfer lists remote folders through Herdr’s connection. It stages each file beside its destination and renames it after copying. **Delete** bypasses the trash. [Transfer details](docs/files.md#how-it-works)
- In full-screen programs, the terminal menu can check clipboard text against visible output to offer **Preview**. [Preview copies and cleanup](docs/preview.md#preview)
- Agents asks installed agent programs for usage data. **Connect** can edit instruction files, install a skill and change Codex’s daemon setting. [Review the changes](docs/agents.md#talking-to-each-other)
- Drawer saves local notes and prompts as plain text on your computer. Anyone with read access to the project’s `.notes` folder can read project notes. **Insert** temporarily uses the clipboard and can replace a copied image. [Drawer storage and controls](docs/drawer.md)
- Automatic version checks contact GitHub. Set Herdr’s update mode to **Off** to check manually.

## Uninstall

Keep Herdr open and follow the [uninstall instructions for your platform](docs/installation.md#uninstall). The installer restores your original layout and keeps backups, local notes, prompts and project files in `.notes/`. To remove the agent instructions added by **Connect**, choose **Agents → Remove instructions** before uninstalling.

## Contributing

[Report a bug or suggest a feature](https://github.com/8link/herdr-files/issues/new/choose). See [Contributing](CONTRIBUTING.md) for test requirements and the details to include in a platform report.

## License

[Apache-2.0](LICENSE). The terminal menu is based on the one in [herdr-app](https://github.com/herdrdev/herdr-app), also licensed under Apache-2.0.
