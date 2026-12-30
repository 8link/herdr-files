// The Updates button of the tab bar, with a dot when Herdr, herdr-core or herdr-files has a newer version.
// The installer copies this file, and versions.js, into its copy of the tab bar.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { openOverlay, checking, theme, shared, setShared, updates, readTextFile, appHome } from "herdr";
import { FOUND, STALE, look, isDue, waiting, installed, sourceOf, isStale } from "./versions.js";

/** The room the button takes with its label. */
export const UPDATES_WIDTH = 96;
const EVERY = 60000;

/** Looks for a newer herdr-files now and then, while the tab bar lives. */
export function watchUpdates(cx) {
  const state = { version: null };
  if (checking()) return state;
  cx.spawn(async (cx) => {
    for (let started = true, retry = 0; ; started = false, await cx.sleep(EVERY)) {
      const version = await installed(readTextFile, appHome());
      if (version !== state.version) { state.version = version; cx.notify(); }
      // Herdr's own files change only when it starts anew.
      if (started) setShared(STALE, await isStale(readTextFile, appHome()));
      // Herdr's own setting counts here too: with Off nothing is asked unless someone presses Check now.
      if (updates().mode === "off" || Date.now() < retry || !isDue(shared(FOUND), version, started)) continue;
      try { setShared(FOUND, await look(fetch, version, await sourceOf(readTextFile, appHome()))); cx.notify(); }
      catch { retry = Date.now() + 300000; }
    }
  });
  return state;
}

export function updatesButton({ version }, label) {
  const t = theme(), new_ = waiting(updates(), shared(FOUND), version, Boolean(shared(STALE)));
  return h_flex().id("herdr-files-updates").h(28).px(9).gap(6).flex_none().items_center().rounded(7)
    .accessibility_label("Updates")
    .tooltip(new_.length ? `New: ${new_.join(", ")}` : "Versions and updates of Herdr, herdr-core and herdr-files")
    .text_size(12.5).text_color(t.muted).hover((s) => s.bg(t.hover))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => openOverlay({ mod: "herdr-files-update", kind: "window", key: "herdr-files-update" }))
    .child(svg("mods/herdr-files-update/updates.svg").size(14))
    .when(label, (el) => el.child("Updates"))
    .when(new_.length > 0, (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.accent)));
}
