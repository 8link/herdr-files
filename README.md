# herdr-files

**Browse files in your terminal’s current folder and transfer them over SSH, right inside [Herdr](https://herdr.dev).**

When an agent saves a screenshot on a server, select its path in the terminal and choose **Preview** to open it on your computer. You can also browse local files, find what’s filling a disk, edit agent instructions and reuse prompts.

[Install](#install) · [Quick start](#quick-start) · [Features](#features) · [Compatibility](#compatibility) · [Uninstall](#uninstall)

![Herdr showing a terminal in /home/demo/project and the same folder in the docked Transfer panel](docs/docked.png)

An independent, open-source community add-on for the Herdr desktop app.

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

## Quick start

1. Focus a local or SSH terminal and click **Transfer** in the tab bar. The window opens in that terminal’s folder.
2. Double-click a folder to open it or a text file to read it. Click **Dock** to keep the list beside your terminal.
3. On an SSH terminal, drag a file into Transfer to upload it. Select a remote file and click **Download** to save it locally.

**Try it from terminal output.** Select a path such as `src/app.js:120`, right-click the selection, then choose **Preview**. Herdr looks in the terminal’s folder first, then at the Git repository root. For a remote path, **Download this file** lets you choose where to save it.

## Features

| [Agents · Claude Code instructions](docs/agents.md) | [Drawer · A reusable code review prompt](docs/drawer.md) |
| --- | --- |
| [![Claude Code project and user instructions on the server](docs/agents.png)](docs/agents.png) | [![Drawer with a file placeholder and Claude Code as the target](docs/drawer.png)](docs/drawer.png) |

| Tool | What you can do |
| --- | --- |
| [Transfer](docs/files.md) | Send files and whole folders, follow progress, and skip, keep both or replace conflicting files. Browse, rename and delete local or remote files. |
| [Viewer and Preview](docs/preview.md) | Read Markdown, source code and logs or view images inside Herdr. Open a read-only copy of a PDF, office document or video in your usual app. |
| [Disk](docs/disk.md) | Click the free-space indicator, choose a disk or project and press **Calculate**. Open a large folder in Transfer with **Show files**. |
| [Agents](docs/agents.md) | Edit `CLAUDE.md` and `AGENTS.md`, inspect skills and hooks, check usage limits for supported agents and connect agents through herdr-core. |
| [Drawer](docs/drawer.md) | Keep notes on your computer or share them with agents as Markdown files in the project. Save selected terminal text as a note or a reusable prompt. |
| [Updates](docs/installation.md#updates) | Check versions of Herdr, herdr-core and herdr-files. Review changes before updating the add-on. |

Transfer, Disk, Agents and Drawer can [dock in the right panel or float](docs/files.md#dock-on-the-right-or-float). Right-click a [space in the sidebar](docs/files.md#right-click-menu-of-a-space) to work with another project.

[Terminal menu](docs/files.md#right-click-menu-in-the-terminal) · [File icons](docs/files.md#file-icons) · [Path completion](docs/files.md#address) · [Transfer limits and troubleshooting](docs/files.md#good-to-know)

## Compatibility

For remote transfers, add a **Linux or macOS** machine to Herdr over SSH. You need `scp` and key-based SSH access without a password prompt. Connections added with `--via` are unsupported for transfers. [Check your SSH setup](docs/installation.md#requirements-for-ssh-transfers)

| Herdr app | Installer | Tested |
| --- | --- | --- |
| Linux | `install.sh` | Both transfer directions and both installers with Herdr 0.1.21, including PowerShell 7 |
| Windows | `install.ps1` | Installer, updates and windows on a GitHub Actions machine |
| Windows with WSL terminals | `install.ps1` on Windows | Not tried yet |
| Linux inside WSL (WSLg) | `install.sh` inside WSL | Not tried yet |
| macOS | `install.sh` | Not tried yet |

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
