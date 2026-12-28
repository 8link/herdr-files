// The text selected in a terminal, free of UI.

// More than any path takes, even one broken over a few rows.
const MOST_ROWS = 20;

/** `selection` as Herdr gives it: { start, end }, both included, in either order. `read(from, count)`
 *  gives rows like Herdr's terminalRows. "" when nothing, or far too much for a path, is selected. */
export function selectedText(selection, read) {
  if (!selection) return "";
  let { start, end } = selection;
  if (end.row < start.row || (end.row === start.row && end.col < start.col)) [start, end] = [end, start];
  const count = end.row - start.row + 1;
  const rows = count <= MOST_ROWS ? read(start.row, count)?.rows ?? [] : [];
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
