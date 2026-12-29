// Where a workspace is. The installer copies this file into its copies of the tab bar and the sidebar.

import { spaces, panes } from "herdr";

/** The shown workspace, or the one with an id: { name, on, folder, terminal }, or null. Its folder is where its first
 *  terminal is: the one on record is often another project's (see file-transfer). */
export function workspace(id = null) {
  const space = spaces().find((s) => (id === null ? s.active : s.id === id));
  if (!space) return null;
  const all = space.tabs.flatMap((x) => panes().filter((p) => p.tab === x.id && p.terminal && p.cwd));
  const machineOf = (address) => (address.includes("/") ? address.slice(0, address.indexOf("/")) : null);
  const first = all.find((p) => machineOf(p.terminal) === (space.machine ?? null)) ?? all[0];
  return first
    ? { name: space.name, on: machineOf(first.terminal), folder: first.cwd, terminal: first.terminal }
    : { name: space.name, on: space.machine ?? null, folder: space.folder.replace(/^~(?=[\\/]|$)[\\/]*/, ""), terminal: null };
}
