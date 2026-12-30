// The text selected in a terminal, free of UI.

// More than any path takes, even one broken over a few rows.
export const PATH_ROWS = 20;
// What can be kept as a note or prompt. Herdr reads 128 rows at a time.
const MOST_ROWS = 2000, READ = 128;

/** `selection` as Herdr gives it: { start, end }, both included, in either order. `read(from, count)`
 *  gives rows like Herdr's terminalRows. "" when nothing, or far too much, is selected. */
export function selectedText(selection, read) {
  if (!selection) return "";
  let { start, end } = selection;
  if (end.row < start.row || (end.row === start.row && end.col < start.col)) [start, end] = [end, start];
  const count = end.row - start.row + 1;
  const rows = [];
  for (let at = 0; count <= MOST_ROWS && at < count; at += READ) rows.push(...(read(start.row + at, Math.min(READ, count - at))?.rows ?? []));
  let text = "";
  rows.forEach(({ cells, wrapped }, i) => {
    const from = i === 0 ? start.col : 0, to = i === count - 1 ? end.col : Infinity;
    let col = 0, line = "";
    for (const cell of cells) {
      if (col >= from && col <= to) line += cell.text || " ";
      col += cell.wide ? 2 : 1;
    }
    // A row that goes on below is one line with it.
    text += wrapped ? line : line.trimEnd() + "\n";
  });
  return text.trim();
}

// Too few signs to tell that it is the text on the screen.
const LEAST = 3;
// Without frames, and the signs of Markdown that a program adds or leaves out when it copies.
const plain = (text) => text.replace(/[│┃▌▎]/g, " ").replace(/[`*]/g, "");

/** Programs that take the whole screen, such as Claude Code and Grok, often select text themselves. Herdr does not
 *  know of that, but they copy it at once. So this is `copied`, the clipboard's text, if all of it is on the screen
 *  (`rows` as Herdr gives them), else "": an address that is not to be seen there may be an old one. */
export function copiedText(copied, rows) {
  const text = (copied ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text || text.length > 20000 || text.split("\n").length > READ) return "";
  const wanted = plain(text).replace(/\s+/g, " ").trim();
  if (wanted.length < LEAST) return "";
  const lines = rows.map(({ cells }) => plain(cells.map((c) => c.text || " ").join("")).trimEnd());
  // Programs break long addresses and paths themselves, at the end of a full row. Other rows are not one word.
  const full = 0.85 * Math.max(...lines.map((l) => l.length));
  const screen = (join) => lines.map((l) => l.trim() + (join && l.length >= full ? "" : " ")).join("").replace(/\s+/g, " ");
  return screen(false).includes(wanted) || screen(true).includes(wanted) ? text : "";
}

/** The web address in selected text, or null. Only http and https, so that nothing else can be started. */
export function webAddress(text) {
  const lines = text.split("\n").map((l) => l.replace(/^[\s│┃]+|[\s│┃]+$/g, ""));
  const at = lines.findIndex((l) => /https?:\/\//i.test(l));
  let url;
  if (at >= 0) {
    let line = lines[at];
    // Broken over rows: goes on as long as it fills a row to its end and the next is one piece too.
    for (const next of lines.slice(at + 1)) {
      if (!/https?:\/\/\S*[^\s.,;:!?)\]}>"'`*]$/i.test(line) || !/^\S+$/.test(next) || /^https?:\/\//i.test(next)) break;
      line += next;
    }
    url = /https?:\/\/[^\s<>"'`“”‘’«»│┃]+/i.exec(line)?.[0].split("](")[0];
  } else {
    // As servers and people write them, when that is all there is.
    const bare = text.trim().replace(/^["'`“”‘’<([{*]+/, "");
    if (/^(?:(?:localhost|\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}(?=$|[/?#.,;:!)\]}>"'`*])|www\.[a-z\d-]+\.[a-z])[^\s<>"'`“”‘’]*["'`“”‘’>]*[.,;:!?]*$/i.test(bare)) url = `http://${bare}`;
  }
  if (!url) return null;
  // What follows an address in a sentence; a bracket only if it was not opened in the address.
  for (let last; last !== url;) {
    last = url;
    url = url.replace(/["'`“”‘’>.,;:!?*]+$/, "");
    for (const [open, shut] of ["()", "[]", "{}"])
      if (url.endsWith(shut) && url.split(shut).length > url.split(open).length) url = url.slice(0, -1);
  }
  return /^https?:\/\/[^/?#]/i.test(url) ? url : null;
}
