# Viewing and previewing files

[← herdr-files](../README.md)

Double-click a file in **Transfer** to read it inside Herdr. Choose **Preview** to open a read-only copy in a local app.

## Viewer

![A Markdown file in the viewer](viewer.png)

Double-click a file to see it inside Herdr. **Preview** and **Download…** are there too.

- **Images**: JPG, PNG, GIF, BMP and WebP, up to 16 MB, which is Herdr's own limit. **Actual size** shows them unshrunk.
- **Markdown** with its formatting. Links to other files open in the same window, web links in your browser.
  Pictures inside the text may not show.
- **Text**: TXT, logs, scripts, settings and any other text. Of a long one the first 1 MB is shown (256 KB if it is saved as UTF-16).

Text and Markdown are only kept in memory. An image has to be a file for Herdr to show it, so a copy is made in
`~/.config/herdr-app/data/herdr-files-view` and deleted a few seconds later. PDF and other types have no viewer; use **Preview**.

## Preview

The file opens in your system's app for its type. The copy is read-only, and changes don't go back to the server. It is saved here:

| Herdr runs on | Folder |
| --- | --- |
| Windows, or in WSL | `%TEMP%\herdr-files-previews`, usually in `C:\Users\YOU\AppData\Local\Temp` |
| Linux | `/tmp/herdr-files-previews-…`, with your user number |
| macOS | `$TMPDIR/herdr-files-previews-…` |

- **Previews folder** at the top of Transfer (in the panel, only its icon) opens that folder. You can delete anything in it.
- Copies stay after you close the app. The next preview deletes those older than a day.
- PDF, images, audio, video and office documents open in their usual app.
- Any other text, such as scripts, settings and HTML, opens as plain text: the copy gets `.txt` added to its name. So nothing is run.
- Programs, archives and other binary files have no preview. Download them instead.

[Preview a path selected in the terminal](files.md#right-click-menu-in-the-terminal)
