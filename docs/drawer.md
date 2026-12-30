# Drawer · Notes and prompts

[← herdr-files](../README.md)

![The Drawer with a prompt open](drawer.png)

Open **Drawer** in the tab bar. It saves changes as you type, and opens again as you left it: the same tab, search and open note or prompt. You can also [save selected terminal text](files.md#right-click-menu-in-the-terminal) as a note or prompt.

## Notes

![Local and project notes in one list, with a project note open](notes.png)

Choose a space or **All spaces**. Filter the list by **All**, **Local** or **Project**. Each note has a label. Open it to see its path.

- **Local** notes stay in Herdr on your computer, even for a remote space. You can still find them after you close the space.
- **Project** notes are Markdown files in `.notes/<title>.md` on the space’s machine. Drawer uses the Git repository root or, outside Git, the space’s folder. Anyone with read access to the folder can read the notes. Agents with write access can edit them too.

Open a note and click **Move to Project** or **Move to Local** to change where it is kept. It stays with the same space.

To make a copy, or to use another space, click **Copy, or another space…**. Choose **Move** or **Copy**, **Local** or **Project**, and a space. The line at the bottom says where the note will go. If it goes to another space, **Show it** opens it there. After a copy, each note changes independently.

![Choosing where a note should go](move-note.png)

### Project files

- A new note is **Local** unless you choose **Project**, or use the **Project** filter where the project already has notes. Drawer creates `.notes` only when you put the first note there, and removes the folder with the last one.
- Changing the title renames the file. If you leave a note untitled, Drawer uses its first line as the filename when you leave the note.
- While Notes is visible, Drawer checks for outside changes about every 5 seconds, or every 20 seconds in **All spaces**. If you and an agent edit the same note, Drawer keeps both versions and marks yours **(my copy)**.
- When Drawer creates `.notes` in a Git repository, it adds `/.notes/` to Git’s local exclude file (usually `.git/info/exclude`) unless Git already ignores the folder. Remove that line if you want to commit the notes. Drawer leaves existing folders’ Git settings alone.
- Drawer skips files larger than 90,000 bytes and refuses a `.notes` folder that is a symbolic link.
- You can pin local notes and prompts. Project notes have no pin.

## Prompts

Prompts work across all spaces. Try `Review {{file}} on {{branch}}`. Drawer asks for each placeholder before use. It fills in `{{folder}}`, `{{branch}}`, `{{space}}`, `{{machine}}` and `{{date}}` for you. You can edit these values.

## Using a note or prompt

To use a note or a prompt, choose the terminal below it. At first that is the one you were in.

| Button | What it does |
| --- | --- |
| **Insert** | Puts the text at the cursor, without Enter, so you can add to it. |
| **Send** | Puts it in and presses Enter (also Ctrl+Enter, Cmd+Enter on macOS). Only to an AI agent. If you have an unfinished message there, it waits until you send or clear it, a minute at most. |
| **Copy** | Copies it. |

- In a plain terminal every line could run as a command. So there is no **Send**, and a text of several lines is only copied: paste it yourself.
- **Insert** uses the clipboard for a moment and then puts your text back there. A copied picture is lost.

## Export and import

![Export and import in the Drawer](backup.png)

Click **⋯** next to **Prompts** to keep a copy of your notes and prompts, or to take them to another computer.

- **Export** saves your **Local** notes and all prompts as `herdr-drawer-<date>.json` in the folder you choose. If that would be over 1 MB, you get one file for notes and one for prompts. **Project** notes and **Deleted** are left out. The file is plain text, not encrypted.
- **Import** first shows what is in the file. Click **Import** to add it. Nothing you have is changed. What you have already is skipped. If a note or prompt differs from yours, both stay and the added one is marked **(imported)**.
- On another computer, notes go to the space with the same name. If it is not open, find them in the list of spaces under **Not open now**.

**Choose…** opens your system’s file window. If there is none, as in some WSL setups, type or paste the path.

## Storage and recovery

**Deleted** keeps the last 50 deleted items on your computer. **Restore** brings a deleted project note back as a **Local** note. Use **Move to Project** to put it back. If you edit an item in two windows at once, Drawer keeps both versions.

Local notes and prompts are plain text in `notes.json` and `prompts.json` under `~/.config/herdr-app/data/herdr-files-drawer`, up to 1 MB each. Keep passwords out of them. Drawer shares their contents with agents only when you insert or send them.

Uninstalling keeps these files and the project’s `.notes/` folder.
