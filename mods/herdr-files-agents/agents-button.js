// The Agents button of the tab bar, with a light: green when the agents on the shown terminal's
// machine can reach each other through herdr-core, orange when something is missing.
// The installer copies this file, and agents.js, into its copy of the tab bar.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, spaces, focused, checking, theme, window, settings, shared, readTextFile, writeTextFile } from "herdr";
import { agentsOf, isReady } from "./agents.js";
import { toolButton, patience } from "./dock.js";

/** The room the button takes with its label. */
export const AGENTS_WIDTH = 92;
/** Changed by the window when it changed something. */
export const CHANGED = "herdr-files.agents-changed";
const EVERY = 5 * 60000;

/** The machine of the focused terminal, else of the shown space; null is this computer. */
export function machine() {
  const f = focused(), terminal = f?.shown ?? f?.terminal;
  if (terminal) return terminal.includes("/") ? terminal.slice(0, terminal.indexOf("/")) : null;
  return spaces().find((s) => s.active)?.machine ?? null;
}

/** `calm`: from patience() in dock.js. */
export const agentsHost = (calm) => ({ exec: calm(exec), read: calm(readTextFile), write: writeTextFile, windows: window()?.platform === "windows" && !settings()?.wsl });

/** Keeps the light up to date while the tab bar lives. */
export function watchAgents(cx) {
  const state = { agents: null, on: null };
  if (checking()) return state;
  const calm = patience(cx);
  cx.spawn(async (cx) => {
    for (let key = null, at = 0; ; await cx.sleep(2000)) {
      const on = machine(), now = `${on}\n${shared(CHANGED) ?? ""}`;
      if (now === key && Date.now() - at < EVERY) continue;
      key = now;
      at = Date.now();
      const agents = await agentsOf(agentsHost(calm), on).catch(() => null);
      Object.assign(state, { agents, on });
      cx.notify();
    }
  });
  return state;
}

export function agentsButton({ agents, on }, label, tool = toolButton()) {
  const t = theme(), ready = agents?.length ? agents.every(isReady) : null, where = on ?? "this computer";
  return tool(h_flex().id("herdr-files-agents").h(28).px(9).gap(6).flex_none().items_center().rounded(7)
    .accessibility_label("AI agents")
    .tooltip(ready === null ? "AI agents and Herdr" : ready ? `The agents on ${where} can reach each other through Herdr` : `Some agents on ${where} are not connected to Herdr. Click to see`)
    .text_size(12.5).text_color(t.muted).hover((s) => s.bg(t.hover)), "herdr-files-agents")
    .child(svg("mods/herdr-files-agents/agents.svg").size(14))
    .when(label, (el) => el.child("Agents"))
    .when(ready !== null, (el) => el.child(div().size(7).flex_none().rounded(4).bg(ready ? t.ansi2 : t.ansi3)));
}
