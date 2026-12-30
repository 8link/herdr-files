// The terminals a text of the Drawer can go to, and putting it there without Enter.

import { spaces, panes, focused, run, exec, readTextFile, writeTextFile, window, settings } from "herdr";
import { typed } from "./drawer.js";

// Agents that have not reported anything to Herdr yet are only known by their program.
const AGENTS = new Set(["claude", "codex", "opencode", "grok", "hermes", "gemini", "copilot", "cursor", "kiro", "amp", "kimi", "antigravity"]);

/** Every terminal in a tab: { address, pane, space, spaceName, tab, tabs, name, icon, tint, agent, status, cwd, branch, machine }. */
export function targets() {
  const all = panes();
  return spaces().flatMap((s) => s.tabs.flatMap((x) => all.filter((p) => p.tab === x.id && p.terminal).map((p) => ({
    address: p.terminal, pane: p.pane, space: s.id, spaceName: s.name, tab: x.name, tabs: s.tabs.length, name: p.name ?? p.program?.name ?? p.title,
    icon: p.program?.icon ?? null, tint: p.program?.tint ?? true, agent: p.program?.agent === true || AGENTS.has(p.program?.key), status: p.status, cwd: p.cwd, branch: p.branch, machine: s.machine,
  }))));
}

/** Where the project of a space is looked for: { on, folder, name }, or null for a space that is not open. Its first terminal's folder,
 *  as Home in the Transfer window: the one on record is often another project's. */
export function projectPlace(id) {
  const space = spaces().find((s) => s.id === id);
  if (!space) return null;
  const machineOf = (address) => (address.includes("/") ? address.slice(0, address.indexOf("/")) : null);
  const first = space.tabs.flatMap((x) => panes().filter((p) => p.tab === x.id && p.terminal && p.cwd)).find((p) => machineOf(p.terminal) === (space.machine ?? null));
  return { on: space.machine ?? null, folder: first?.cwd ?? space.folder.replace(/^~(?=[\\/]|$)[\\/]*/, ""), name: space.name };
}

/** What project.js works with. `calm`: from patience() in dock.js. */
export const projectHost = (calm) => ({ exec: calm(exec), read: calm(readTextFile), write: writeTextFile, windows: window()?.platform === "windows" && !settings()?.wsl });

/** The one with that address, else the one in use, else one of the shown space. */
export function targetOf(list, address) {
  const f = focused(), shown = spaces().find((s) => s.active)?.id;
  return list.find((x) => x.address === address) ?? list.find((x) => x.pane === f?.pane) ?? list.find((x) => x.space === shown) ?? null;
}

/** Puts a text at the cursor of a terminal, which gets the keyboard. Herdr can only paste there what is on the clipboard, so
 *  that is changed for a moment. Resolves with "pasted", or "copied" when it has to be pasted by hand. */
export async function insert(cx, target, value) {
  const text = typed(value);
  run("pane.focus", { pane: target.pane });
  // A shell may run each line of a text as soon as it gets it. Agents take it as one.
  if (!target.agent && text.includes("\n")) { cx.write_to_clipboard(text); return "copied"; }
  for (let i = 0; ; i++) {
    const f = focused();
    if (f?.pane === target.pane && (f.shown ?? f.terminal) === target.address) break;
    if (i > 40) throw new Error("Herdr did not change to that terminal");
    await cx.sleep(50);
  }
  const before = cx.read_from_clipboard();
  cx.write_to_clipboard(text);
  run("terminal.paste");
  await cx.sleep(400);
  if (before !== undefined && cx.read_from_clipboard() === text) cx.write_to_clipboard(before);
  return "pasted";
}
