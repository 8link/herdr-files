// Windows that can also be docked: shown in Herdr's right panel, where Files and Changes are.
// Also what all of the windows need: their buttons, changing their size, and waiting for a busy machine.
// The installer copies this file into the other mods of herdr-files, and into its copies of the tab bar and the
// sidebar, as a mod can't use the files of another. It also adds the windows to the panel of the layout.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, props, layout, spaces, panes, focused, shared, setShared, openOverlay, closeOverlay, settings, theme } from "herdr";

/** The windows that can be docked. In the panel each has its own name as its id. */
export const TOOLS = ["file-transfer", "herdr-files-disk", "herdr-files-agents", "herdr-files-drawer"];
/** Below this width a window has little room beside its list. */
export const NARROW = 480;
/** Below this one the buttons of its top row have no text. */
export const BARE = 340;
const PANEL = "panel", STACK = "panel-body", DOCKED = "herdr-files.docked";
const askKey = (mod) => `herdr-files.ask.${mod}`;

function node(id, at = layout()) {
  if (at?.id === id) return at;
  for (const child of at?.children ?? []) { const found = node(id, child); if (found) return found; }
  return null;
}

/** Whether the shown layout has a place for it. */
export const canDock = (mod) => Boolean(node(STACK)?.children?.some((c) => c.id === mod)) && Boolean(node(PANEL));
/** Whether its button opens it in the panel. */
export const isDocked = (mod) => shared(DOCKED)?.[mod] === true && canDock(mod);
export const dockedTools = () => TOOLS.filter(isDocked);
/** What the panel shows, or null while it is hidden. */
export const panelShows = () => { const panel = node(PANEL); return panel && !panel.hidden ? node(STACK)?.active ?? null : null; };
/** Whether this copy of a window is the one in the panel. */
export const inPanel = () => props()?.docked === true;

export const hidePanel = () => run("layout.hide", { id: PANEL });

/** A machine runs 16 commands at once for all of Herdr and refuses the next one. With `const calm = patience(cx)`, `calm(exec)` is
 *  `exec` that then tries again until there is room, as nothing was started. The first try is at once. */
export function patience(cx) {
  const waiting = [];
  cx.spawn(async (cx) => { for (;;) { await cx.sleep(300); for (const go of waiting.splice(0)) go(); } });
  return (what) => async (...args) => {
    for (const from = Date.now(); ;) {
      try { return await what(...args); } catch (e) {
        if (!/execs are running already/.test(String(e?.message ?? e))) throw e;
        if (Date.now() - from > 40000) throw new Error("Herdr runs too many commands there at once. Try again in a moment.");
      }
      await new Promise((go) => waiting.push(go));
    }
  };
}

/** Opens it in the panel. `about`: what it should show, as the window's props; without, it stays as it was. */
export function openInPanel(mod, about = null) {
  if (about) setShared(askKey(mod), { about, at: Date.now() });
  run("layout.select", { stack: STACK, child: mod });
  run("layout.show", { id: PANEL });
}

export const openWindow = (mod, about = {}) => openOverlay({ mod, kind: "window", props: { ...about, float: true } });

/** Opens it where the user has it. */
export const openTool = (mod, about = {}) => (isDocked(mod) ? openInPanel(mod, about) : openWindow(mod, about));

/** Moves this window into the panel or out of it, and remembers that. */
export function move(mod, about) {
  const docked = inPanel(), { overlay } = props() ?? {};
  setShared(DOCKED, { ...shared(DOCKED), [mod]: !docked });
  if (docked) { hidePanel(); openWindow(mod, about); }
  else { openInPanel(mod, about); closeOverlay(overlay); }
}

/** For a window opened from the command palette, which knows nothing of docking: true if it goes to the panel instead. */
export function goesToPanel(mod, cx) {
  const { overlay, ...about } = props() ?? {};
  if (!overlay || Object.keys(about).length || !isDocked(mod)) return false;
  cx.spawn(async () => { openInPanel(mod); closeOverlay(overlay); });
  return true;
}

// What it was asked to show, once. An old request is one that nobody took.
function asked(mod) {
  const ask = shared(askKey(mod));
  if (!ask) return null;
  setShared(askKey(mod), null);
  return Math.abs(Date.now() - ask.at) < 10000 ? ask.about : null;
}

// The shown space, or null while Herdr is still changing to it.
function place() {
  const space = spaces().find((s) => s.active);
  if (!space) return null;
  const has = panes().some((p) => p.terminal && space.tabs.some((x) => x.id === p.tab));
  return has && focused()?.space !== space.id ? null : `${space.id} ${has}`;
}

/** Runs the copy in the panel: `view.begin(cx, about)` at the start, for each request, and when another space is shown.
 *  Not while `view.free` is false. Then a request opens a window. */
export function stayInPanel(mod, view, cx) {
  // `at`: the space it shows. What was asked for may be of another, so that holds only until the space changes.
  let at = place(), last = at;
  const first = asked(mod);
  let other = Boolean(first);
  if (first) view.handle.focus();
  view.begin(cx, first ?? {});
  cx.spawn(async (cx) => {
    for (;;) {
      await cx.sleep(250);
      const about = asked(mod);
      if (about) {
        if (view.free) { at = last = place(); other = true; view.handle.focus(); view.begin(cx, about); }
        else if (Object.keys(about).length) openWindow(mod, about);
        continue;
      }
      const now = place();
      if (now !== null && now !== last) { last = now; if (other) at = null; other = false; }
      if (now === null || now === at || !view.free || panelShows() !== mod) continue;
      at = now;
      view.begin(cx, {});
    }
  });
}

/** Keeps `view.room`, the size of the panel, up to date. */
export const measured = (el, view) => el.size_full().min_w(0).min_h(0).overflow_hidden().on_size_change(({ width, height }, cx) => {
  const room = { width: Math.round(width / zoomed()), height: Math.round(height / zoomed()) };
  if (room.width === view.room?.width && room.height === view.room?.height) return;
  view.room = room;
  cx.notify();
});
const zoomed = () => Number(settings()?.zoom) || 1;
// Any size, made to fit in Herdr's window. A height of null: as high as what is in it.
function fitting(size, { start, least }) {
  const view = globalThis.window.viewport_size();
  const fit = (side) => { const want = Number(size?.[side]) || start[side]; return want && least[side] ? Math.round(Math.min(Math.max(least[side], want), view[side] / zoomed() - 24)) : null; };
  return { width: fit("width"), height: fit("height") };
}

/** The size of a floating window: { width, height }, as the user left it. `spec`: { key, start, least }, where `key` is where the size is
 *  kept, and `start` and `least` are sizes. A `start.height` of null is as high as what is in it, until the user changes it, or always
 *  without a `least.height`. */
export const sizeOf = (view, spec) => view.sizing?.size ?? fitting(shared(spec.key), spec);

/** Gives a floating window that size, with a right and a bottom edge and a corner to drag. Herdr's windows have no resizing of their
 *  own, but are as big as what is in them. While that goes on, `view.sizing` is { edge, from, start, size, centred }. */
export function resizable(el, view, spec) {
  const t = theme(), size = sizeOf(view, spec), auto = size.height === null, flat = !spec.least.height;
  const end = (cx) => {
    const s = view.sizing;
    if (!s) return;
    view.sizing = null;
    if (s.size !== s.start) setShared(spec.key, s.size);
    cx.notify();
  };
  const drag = (e, cx) => {
    const s = view.sizing, port = globalThis.window.viewport_size();
    if (e.pressed_button !== "left") return end(cx);
    // Until it is moved, Herdr keeps the window centred: then both sides grow, so the
    // edge follows the pointer only at twice the pace.
    s.centred ??= {
      width: Math.abs(e.bounds.x + e.bounds.width / 2 - port.width / 2) < 2,
      height: Math.abs(e.bounds.y + e.bounds.height / 2 - port.height / 2) < 2,
    };
    s.high ??= s.start.height ?? e.bounds.height / zoomed();
    const grown = (side, from, moved) => from + moved / zoomed() * (s.centred[side] ? 2 : 1);
    const now = fitting({
      width: s.edge === "bottom" ? s.start.width : grown("width", s.start.width, e.position.x - s.from.x),
      height: s.edge === "right" ? s.start.height : grown("height", s.high, e.position.y - s.from.y),
    }, spec);
    if (now.width === s.size.width && now.height === s.size.height) return;
    s.size = now;
    cx.notify();
  };
  const grip = (edge) => div().id(`size-${edge}`).absolute().right(0).bottom(0).on_mouse_down("left", (e, cx) => {
    cx.stop_propagation();
    view.sizing = { edge: flat ? "right" : edge, from: e.position, start: size, size, centred: null };
    cx.notify();
  });
  return el.relative().w(size.width).when(!auto, (el) => el.h(size.height)).flex_none().bg(t.popover)
    .on_window_mouse_move((e, cx) => {
      if (view.sizing) return drag(e, cx);
      // Herdr's own window may have changed size, which redraws nothing here.
      const now = sizeOf(view, spec);
      if (now.width !== size.width || now.height !== size.height) cx.notify();
    })
    .when(Boolean(view.sizing), (el) => el.on_window_mouse_up("left", (_e, cx) => end(cx)))
    .child(grip("right").top(0).w(6).cursor_ew_resize())
    .when(!flat, (el) => el.child(grip("bottom").left(0).h(6).cursor_ns_resize()))
    .child((flat ? grip("corner").cursor_ew_resize() : grip("corner").cursor_nwse_resize()).size(16)
      .child(div().absolute().right(4).bottom(4).size(7).border_r_2().border_b_2().border_color(t.dim)));
}

/** The size of the panel until it was measured. */
export const ROOM = { width: 367, height: 600 };

const headButton = (id, icon, label, tip, bare) => h_flex().id(id).h(30).px(bare ? 8 : 11).gap(6).flex_none().items_center().rounded(8).border_1().text_size(12.5)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .accessibility_label(label).tooltip(tip)
  .child(svg(`mods/herdr-files-dock/${icon}.svg`).size(14).flex_none()).when(!bare, (el) => el.child(label));

export function closeButton(id, onClick, bare = false) {
  const t = theme();
  return headButton(id, "close", "Close", "Close", bare).border_color(t.input).bg(t.raised).text_color(t.muted)
    .cursor_pointer().hover((s) => s.bg(`${t.ansi1}1f`).border_color(`${t.ansi1}66`).text_color(t.ansi1)).on_click((_e, cx) => onClick(cx));
}

export function refreshButton(id, enabled, onClick, bare = false) {
  const t = theme();
  return headButton(id, "refresh", "Refresh", "Refresh", bare).border_color(t.input).bg(t.raised).text_color(t.foreground)
    .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx))).when(!enabled, (el) => el.opacity(0.45));
}

/** Dock, or Float in the panel. `wait`: why not now, or null. Null where the layout has no panel for it. */
export function dockButton(mod, about, wait = null, bare = false) {
  if (!canDock(mod)) return null;
  const t = theme(), docked = inPanel();
  return headButton("herdr-files-dock", docked ? "float" : "dock", docked ? "Float" : "Dock", wait ?? (docked ? "Open as a floating window" : "Dock to the right panel"), bare)
    .border_color(`${t.accent}59`).bg(`${t.accent}1a`).text_color(t.accent)
    .when(!wait, (el) => el.cursor_pointer().hover((s) => s.bg(`${t.accent}33`)).on_click(() => move(mod, about())))
    .when(Boolean(wait), (el) => el.opacity(0.45));
}

/** The free part of a window's top row: a double-click docks it, or takes it out. */
export const titleBar = (el, mod, about, wait = null) => el.on_mouse_down("left", (e, cx) => {
  if (e.click_count !== 2 || wait || !canDock(mod)) return;
  cx.stop_propagation();
  move(mod, about());
});

/** What a button of the tab bar does: opens the window, or shows and hides it in the panel.
 *  `choose(tool or null, cx)` changes the panel. Without it the button only opens the window. */
export const toolButton = (choose = null) => (el, mod) => {
  const t = theme(), on = choose !== null && panelShows() === mod;
  return el.when(on, (el) => el.bg(t.selected).text_color(t.foreground))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => (on ? choose(null, cx) : choose && isDocked(mod) ? choose(mod, cx) : openWindow(mod)))
    .when(choose !== null && canDock(mod), (el) => el.on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "herdr-files-dock", kind: "popup", width: 200, height: 72, props: { tool: mod } });
    }));
};
