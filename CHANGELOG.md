# Changelog

## Not released yet

- **Agents:** a **Usage** button shows what all agents tell about their usage in one place: limits with a circle that fills up until the reset, where Claude Code's usage comes from, and Codex's tokens for each day. **Auto refresh** reads it again every 10 minutes while the window is open, or as often as you choose.
- **Agents:** an agent that does not answer for a while keeps its last usage, with the time it is from, and is asked again after a minute.
- **Agents:** Pi, with its instructions, skills and extensions. **Connect** works for it too.
- **Transfer:** **Previews folder** is now called **Temp folder**, as its files are temporary.

## 0.1.0

The first release. Six tools for the Herdr app, in its tab bar, right-click menus and command palette:

- **Transfer:** browse, send, download, rename and delete files and folders on your computer and on SSH machines. Two panels show any two computers or folders side by side: drag to copy, drag with the right button to copy or move. Click a column to sort by name, size or date.
- **Viewer and Preview:** Markdown, code, logs and images inside Herdr. Select a path in the terminal and right-click to open or download it.
- **Agents:** the AI agents on a machine, with their instructions, skills, hooks and used limits. **Connect** lets them pass work to each other.
- **Drawer:** notes for each space, local or in the project, and prompts to use again in any terminal or agent.
- **Disk:** free space, and which folders take it.
- **Updates:** versions of Herdr, herdr-core and herdr-files in one place.

Transfer, Disk, Agents and Drawer can float or be docked on the right.

Good to know:

- Transfers need `scp` and SSH with a key, without a password prompt, to a Linux or macOS machine. Connections added with `--via` don't work for transfers between computers.
- Between two servers, files pass through your computer.
- **Delete** in Transfer bypasses the trash.
- What was tested where: see [Compatibility](https://github.com/8link/herdr-files#compatibility).
- The installer and **Updates** always take the newest version from `main`. A release marks a point in the history. To install exactly this one, see [Installation](https://github.com/8link/herdr-files/blob/main/docs/installation.md).
