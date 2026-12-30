# Working with files

[← herdr-files](../README.md)

![Transfer with two folders selected](screenshot.png)

Click a terminal, then **Transfer** in the tab bar. Or right-click the terminal and choose **Send files…** or
**Download files…**, or pick **Transfer files** in the command palette (Ctrl+Shift+P, Cmd+Shift+P on macOS).

| To | Do this |
| --- | --- |
| Open a folder | Double-click it. A single click selects it, as with files. `..` goes one folder up, **Home** to the workspace's project: where its first terminal is, or the top of that git repository. |
| Go back and forward | The side buttons of the mouse, as in a browser. With nothing to go back to, back opens the folder above. |
| View a file | Double-click it. Its [icon](#file-icons) tells whether that works. |
| Go to a path | Click the address (or Ctrl+L), type or paste the path, press Enter. A file opens as a preview. |
| Download | Tick files and folders, then **Download**. Or right-click one. |
| Copy or move between two computers or folders | **[Second panel](#second-panel-any-two-computers-side-by-side)**, then drag from one side to the other. |
| Send | Drop files and folders on the window. Or **Send…** (Windows and macOS: **Send files…**, **Send folder…**). |
| Stop a copy | **Stop**. No half-copied file is left under the real name. |
| Sort | Click a column's name: **Name**, **Size** or **Date**. Another click turns the order round, the arrow shows which way. With two lists, each has its own. |
| Move the window | Drag its background. |
| Resize the window | Drag its right or bottom edge, or the corner. All floating windows of herdr-files can be resized this way, and each keeps its size. |

If something with the same name is already there, you choose: skip it, keep both, or replace it. Folders are merged: files with the same name
are replaced, others stay. The sorting and window size are remembered.

## Second panel: any two computers side by side

![A server on the left and this computer on the right, with the menu to copy or move what was dragged](two-panels.png)

**Second panel** at the top shows two lists beside each other: at first your computer and the server.

- **Choose whose files a list shows** with the button above it: this computer or any machine you added to Herdr, with its address. Any two will do: a server on
  the left and your computer on the right, two folders of your computer, two folders of one server, or two servers.
- **Drag** files or folders to the other side to copy them into the folder shown there. Tick several to drag them together.
- **Drag with the right button** and let go to choose: **Copy**, **Move** or **Cancel**. Esc cancels a drag.
- If a name is taken, you are asked as usual. A copy into the same folder gets a new name, such as `notes (2).md`.
- **Copy →** and **← Copy** at the bottom do the same for what is ticked.
- The right-click menu works on both sides: preview, copy path, rename, new folder and delete.
- Files dropped from another program go to the list you drop them on, if it shows a server.
- What is on the left and on the right is remembered, with the folders. The list of the machine your terminal runs on opens where that terminal is.
- Press **Second panel** again to go back to one list. Docked, there is no room for two: the button takes the window out of the panel and shows both.

**Moving** deletes the original only after all of it was copied. If something could not be copied, or changed meanwhile, the original stays and the window says so.
Home folders, system folders and whole disks can't be moved. Between two servers the files pass through your computer, which needs room for them for a while.

## Dock on the right, or float

![Transfer docked in Herdr's right panel](docked.png)

Transfer, Disk space, AI agents and Drawer open as floating windows. **Dock** at the top moves the window into Herdr's right panel, **Float** takes it out again.
A double-click on the window's top row does the same. Folder and selection stay. Each tool remembers its place, and opens there from everywhere: the tab bar, the menus and the command palette.

- The button in the tab bar shows and closes the window, docked or floating. It is highlighted while the window is open.
- Docked, the tools take turns: opening one puts it in place of the other. Drag the panel's edge for more room.
- Floating, all can be open at once, one window each. A window opens where you left it.
- A right-click on the button also changes the place: **Floating window** or **Docked on the right**.
- **AI agents** opens again on the agent and tab you left, Drawer on the same note or prompt.
- A docked window goes with the space you are in. It waits while files are copied or a file is open for editing.
- Hiding the panel doesn't stop a copy: it goes on, and a message tells when it is done.
- While files are copied, or something is not finished, a window stays open where it is, and says why.
- Updates, the viewer and the small preview and download windows always float. In a layout without Herdr's right panel there is no **Dock**.

## Right-click menu in the terminal

![The right-click menu in the terminal, with a path selected](terminal-menu.png)

Select text and right-click it. Choose **Save as note…** or **Save as prompt…** to keep it in [Drawer](drawer.md). Confirm or edit the name. For a note, choose **Local** (your computer) or **Project**. A name is required. Click **Save** to finish.

For selections of up to 20 lines, you can also open a path such as `src/app.js:120` with **Preview**. The file opens on your computer. If the file is missing, a **File not found** message appears briefly.

For a remote path, **Download this file** has the same 20-line limit. Choose where to save the file or folder on your computer. The window closes when the download finishes.

**Copy** copies the selected text. **Paste** pastes at the cursor.

- Paths are looked for from the terminal's folder, then from the top of its git repository.
- Quotes, brackets and line numbers around the path don't matter, nor does a path broken over two rows.
- If the path is a folder, the files window opens there.
- A web address, such as `http://192.168.1.20:8080`, opens in the browser on your computer. `localhost` there means your computer, not the server.
- Programs that take the whole screen, such as Grok and Claude Code in full screen, select text themselves and copy it at once. There the menu
  looks at the clipboard when it opens, and offers Preview if all of that text is on the screen. Opening the menu alone does not save or send the text.
  A link that shows only its name has no Preview, as its address can't be checked: click it in the program itself.
  If a program doesn't copy what you select, hold Shift while selecting.

## Right-click menu of a space

![The right-click menu of a space](space-menu.png)

Right-click a space in the sidebar's **Spaces** list for **Transfer files…** (**Browse files…** on your own computer), **Disk space**,
**AI agents** and **Notes**. They are about the space you click, which need not be the one shown.

## Right-click menu in the window

![The right-click menu of a file](menu.png)

- **Preview** opens a copy of the file on your computer.
- **Download** saves the file on your computer.
- **Copy path** copies the full path on the server.
- **Rename** never replaces another file.
- **Delete** asks first, and says where, what, and how many files are in the folders. Nothing goes to the trash, on the server or on your computer,
  so it can't be undone. Your home folder, the system's folders and folders that hold them are never deleted. Of a link, only the link is.
- **New folder** makes a folder in the one shown. Right-clicking an empty place in the list offers it too.

Folders have Open, Copy path, Rename, New folder and Delete. With several ticked, Download, Copy paths and Delete work on all of them.

## Files on this computer

When the terminal runs on your own computer, the window says **Files on this computer**. Its right-click menu in the terminal has
**Browse files…** instead of sending and downloading. All else works the same: preview, copy path, rename, delete, address and sorting.
Delete is final here too: files don't go to the trash.

## File icons

A **color** means that a double-click shows the file inside Herdr. Grey icons indicate files that may need another app. The shape tells the type:

| Icon | Files | Double-click |
| --- | --- | --- |
| Colored picture, `M↓`, `</>`, page with lines | Image, Markdown, code, text | Shows it in the [viewer](preview.md#viewer) |
| Grey page with an arrow, note, film or picture | PDF and office documents, audio, video, images the viewer can't show | No viewer: use **Preview** |
| Grey page with a question mark | Unknown type | Shows it if it is text |
| Grey page with a cross | Archives, programs, databases and the like | Nothing to show: download it |

Point at an icon to read the same. It goes by the name and size; the file is not read for it.

## Address

While you type, matching folders and files show below. **Tab** completes the name, the arrow keys choose another one, Enter opens it.
A path can start with `/`, with `~` for your home folder on the server, or with neither, from the folder shown.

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
