// The folders one was in, for the back and forward buttons of a mouse. Free of UI.

const LONGEST = 100;

/** `back` and `forward` hold paths, the nearest last. */
export const newPast = () => ({ back: [], forward: [] });

/** Notes a move to a folder by any other way than the two buttons. */
export function moved(past, from, to) {
  if (!from || from === to) return;
  past.back = [...past.back, from].slice(-LONGEST);
  past.forward = [];
}

/** Where a button leads, or null. With nothing to go back to, that is the folder above. */
export const target = (past, way, parent) => past[way].at(-1) ?? (way === "back" ? parent : null);

/** Notes that a button led from one folder to another; without `to`, that the folder could not be opened.
 *  It is kept for another try, as the connection may have failed, and given up when that fails too. */
export function stepped(past, way, from, to) {
  const path = past[way].at(-1);
  if (!to && past.failed !== path) { past.failed = path; return; }
  past.failed = null;
  past[way].pop();
  if (to && to !== from) past[way === "back" ? "forward" : "back"].push(from);
}
