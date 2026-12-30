// Windows that can also be docked: shown in Herdr's right panel, where Files and Changes are.
// Also what all of the windows need: their buttons, changing their size, and waiting for a busy machine.
// The installer copies this file into the other mods of herdr-files, and into its copies of the tab bar and the
// sidebar, as a mod can't use the files of another. It also adds the windows to the panel of the layout.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, props, layout, spaces, panes, focused, shared, setShared, openOverlay, closeOverlay, notify, checking, settings, theme } from "herdr";

/** The windows that can be docked. In the panel each has its own name as its id. */
export const TOOLS = ["file-transfer", "herdr-files-disk", "herdr-files-agents", "herdr-files-drawer"];
// All that have one window, in the order in which they open beside each other.
const WINDOWS = [...TOOLS, "herdr-files-update"];
const NAMES = { "file-transfer": "Transfer", "herdr-files-disk": "Disk space", "herdr-files-agents": "AI agents", "herdr-files-drawer": "Drawer" };
/** Below this width a window has little room beside its list. */
export const NARROW = 480;
/** Below this one the buttons of its top row have no text. */
export const BARE = 340;
const PANEL = "panel", STACK = "panel-body", DOCKED = "herdr-files.docked";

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

// Each tool has one window: in the panel or floating, as the user left it. No mod can see the windows of another, so
// each says in `shared` that it is there, and does itself what it is asked: only it knows whether that loses something.
const liveKey = (mod, where) => `herdr-files.${where}.${mod}`, askKey = (mod, where) => `herdr-files.ask.${where}.${mod}`;
/** Whether its floating window is open. */
export const isOpen = (mod) => Boolean(shared(liveKey(mod, "window")));
// The one floating window of a tool, and not one for a single file or note.
const isMain = () => props()?.main === true;
const setPlace = (mod, docked) => setShared(DOCKED, { ...shared(DOCKED), [mod]: docked });
const ask = (mod, where, what) => setShared(askKey(mod, where), { ...what, at: Date.now() });

/** Opens it in the panel. `about`: what it should show, as the window's props; without, it stays as it was. */
function openInPanel(mod, about = null) {
  if (about) ask(mod, "panel", { about });
  run("layout.select", { stack: STACK, child: mod });
  run("layout.show", { id: PANEL });
}

/** Opens a window of its own for one thing, such as a preview, beside the tool's window. */
export const openExtra = (mod, about) => openOverlay({ mod, kind: "window", props: about });

// By its key Herdr knows where it was left. One that was never moved opens in the middle, or beside the middle if others are open:
// else it would hide them. An open one is replaced, in its place and on top.
function openWindow(mod, about = {}) {
  // It has one window.
  if (panelShows() === mod) hidePanel();
  const others = !isOpen(mod) && WINDOWS.some((other) => other !== mod && isOpen(other));
  return openOverlay({ mod, kind: "window", key: mod, props: { ...about, main: true }, ...(others ? { at: beside(mod) } : {}) });
}

// A place of its own for each window, where it still fits. As it first opens, or as the user made it.
const SIZES = { "file-transfer": ["file-transfer.size", 760, 640], "herdr-files-disk": ["herdr-files.size.disk", 600, 680], "herdr-files-agents": ["herdr-files.size.agents", 900, 640],
  "herdr-files-drawer": ["herdr-files.size.drawer", 840, 600], "herdr-files-update": ["herdr-files.size.updates", 540, 420] };
/** Whether Transfer shows this computer's files too: { open, folder }. */
export const SIDE = "file-transfer.side";
const TWO = ["file-transfer.size-two", 1120, 680];
function beside(mod) {
  const at = WINDOWS.indexOf(mod), [key, width, height] = mod === "file-transfer" && shared(SIDE)?.open ? TWO : SIZES[mod], size = shared(key), zoom = zoomed(), view = globalThis.window.viewport_size();
  const fit = (want, room, side) => Math.round(Math.max(12, Math.min(want, room - 12 - side * zoom)));
  return { x: fit(60 + 40 * at, view.width, size?.width || width), y: fit(50 + 34 * at, view.height, size?.height || height) };
}

/** Opens it where the user has it, or shows the open one. `about`: what to show, else it stays as it was. */
export function openTool(mod, about = null) {
  if (isDocked(mod)) openInPanel(mod, about);
  else if (isOpen(mod)) ask(mod, "window", { about });
  else openWindow(mod, about ?? {});
}

/** Moves this window into the panel or out of it, and remembers that. */
export function move(mod, about) {
  const docked = inPanel(), { overlay } = props() ?? {};
  setPlace(mod, !docked);
  if (docked) openWindow(mod, about);
  else { openInPanel(mod, about); closeOverlay(overlay); }
}

/** Shows a tool in the panel (`docked`) or floating, from now on. */
export function placeTool(mod, docked) {
  if (isDocked(mod) === docked) return openTool(mod);
  const from = docked ? "window" : "panel";
  if (shared(liveKey(mod, from))) return ask(mod, from, { move: true });
  setPlace(mod, docked);
  if (docked) return openInPanel(mod, {});
  openWindow(mod);
}

/** For a window opened from the command palette, which knows nothing of all this: true if this copy only passes that on. */
export function passedOn(mod, cx) {
  const { overlay, ...about } = props() ?? {};
  if (!overlay || Object.keys(about).length) return false;
  cx.spawn(async (cx) => {
    openTool(mod);
    // Herdr may have ended without the window saying so.
    for (let i = 0; i < 15 && !isDocked(mod) && shared(askKey(mod, "window")); i++) await cx.sleep(100);
    if (asked(mod, "window") && !isDocked(mod)) { setShared(liveKey(mod, "window"), null); openWindow(mod); }
    closeOverlay(overlay);
  });
  return true;
}

// What it was asked, once. An old request is one that nobody took.
function asked(mod, where) {
  const what = shared(askKey(mod, where));
  if (!what) return null;
  setShared(askKey(mod, where), null);
  return Math.abs(Date.now() - what.at) < 10000 ? what : null;
}

// Says that this copy is there, also after the tab bar forgot it.
function alive(mod, where, view) {
  view.mark ??= { key: liveKey(mod, where), id: `${Date.now()}-${Math.random()}` };
  if (shared(view.mark.key) !== view.mark.id) setShared(view.mark.key, view.mark.id);
}

/** For the `close` of a window. */
export function gone({ mark }) { if (mark && shared(mark.key) === mark.id) setShared(mark.key, null); }

function moveAsked(mod, view, about) {
  if (view.wait) notify({ title: `${NAMES[mod]} stays where it is for now`, body: view.wait, level: "warning" });
  else move(mod, about());
}

/** Runs a floating window: `view.quit(cx)` closes it as its button does, `view.wait` tells why it can't go now, or null. */
export function keepWindow(mod, view, cx) {
  if (!isMain()) return;
  alive(mod, "window", view);
  cx.spawn(async (cx) => {
    for (;;) {
      await cx.sleep(120);
      alive(mod, "window", view);
      const what = asked(mod, "window");
      if (!what) continue;
      if (what.close) view.quit(cx);
      else if (what.move) moveAsked(mod, view, () => view.about());
      // A window opened anew is on top.
      else if (what.about) (view.free && !view.wait ? openWindow : openExtra)(mod, what.about);
      else if (!view.wait) openWindow(mod, view.about());
    }
  });
}

/** For the tab bar: forgets the windows of before Herdr's start, and does what was asked of one that is not there. */
export function watchWindows(cx) {
  if (checking()) return;
  for (const mod of WINDOWS) for (const where of ["window", "panel"]) if (shared(liveKey(mod, where))) setShared(liveKey(mod, where), null);
  cx.spawn(async (cx) => {
    for (;;) {
      await cx.sleep(500);
      for (const mod of WINDOWS) for (const where of ["window", "panel"]) {
        const what = shared(askKey(mod, where));
        // What the panel should show waits there until it is up.
        if (!what || Date.now() - what.at < 1200 || (where === "panel" && !what.move)) continue;
        setShared(askKey(mod, where), null);
        setShared(liveKey(mod, where), null);
        if (what.move) placeTool(mod, where === "window");
        else if (!what.close) openWindow(mod, what.about ?? {});
      }
    }
  });
}

// The shown space, or null while Herdr is still changing to it.
function place() {
  const space = spaces().find((s) => s.active);
  if (!space) return null;
  const has = panes().some((p) => p.terminal && space.tabs.some((x) => x.id === p.tab));
  return has && focused()?.space !== space.id ? null : `${space.id} ${has}`;
}

/** Runs the copy in the panel: `view.begin(cx, about)` at the start, for each request, and when another space is shown.
 *  With `back` in it, it is to show what it did when it was closed.
 *  Not while `view.free` is false. Then a request opens a window.
 *  `view.wait` as in keepWindow. */
export function stayInPanel(mod, view, cx) {
  // `at`: the space it shows. What was asked for may be of another, so that holds only until the space changes.
  let at = place(), last = at;
  alive(mod, "panel", view);
  const first = asked(mod, "panel")?.about;
  let other = Boolean(first);
  if (first) view.handle.focus();
  view.begin(cx, first ?? { back: true });
  cx.spawn(async (cx) => {
    for (;;) {
      await cx.sleep(250);
      alive(mod, "panel", view);
      const what = asked(mod, "panel"), about = what?.about;
      // Hidden, it may still be at another space.
      if (what?.move) { moveAsked(mod, view, () => (panelShows() === mod || !view.free ? view.about() : {})); continue; }
      if (about) {
        if (view.free) { at = last = place(); other = true; view.handle.focus(); view.begin(cx, Object.keys(about).length ? about : { back: true }); }
        else if (Object.keys(about).length) openExtra(mod, about);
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

/** A button for a window's top row. */
export const headButton = (id, icon, label, tip, bare) => h_flex().id(id).h(30).px(bare ? 8 : 11).gap(6).flex_none().items_center().rounded(8).border_1().text_size(12.5)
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

const canMove = (mod) => canDock(mod) && (inPanel() || isMain());

/** Dock, or Float in the panel. `wait`: why not now, or null. Null where the layout has no panel for it, and in a window for one thing. */
export function dockButton(mod, about, wait = null, bare = false) {
  if (!canMove(mod)) return null;
  const t = theme(), docked = inPanel();
  return headButton("herdr-files-dock", docked ? "float" : "dock", docked ? "Float" : "Dock", wait ?? (docked ? "Open as a floating window" : "Dock to the right panel"), bare)
    .border_color(`${t.accent}59`).bg(`${t.accent}1a`).text_color(t.accent)
    .when(!wait, (el) => el.cursor_pointer().hover((s) => s.bg(`${t.accent}33`)).on_click(() => move(mod, about())))
    .when(Boolean(wait), (el) => el.opacity(0.45));
}

/** The free part of a window's top row: a double-click docks it, or takes it out. */
export const titleBar = (el, mod, about, wait = null) => el.on_mouse_down("left", (e, cx) => {
  if (e.click_count !== 2 || wait || !canMove(mod)) return;
  cx.stop_propagation();
  move(mod, about());
});

/** Around our buttons in the tab bar, to tell them from Herdr's own Files and Changes beside them. */
export const toolFrame = () => h_flex().id("herdr-files-tools").h(30).mr(6).flex_none().items_center().rounded(8).border_1().border_color(theme().border);
/** The room it takes besides the buttons. */
export const FRAME_WIDTH = 8;

/** What a button of the tab bar does: shows the window where the user has it, or closes it.
 *  `choose(tool or null, cx)` changes the panel. Without it the button knows only floating windows. */
export const toolButton = (choose = null) => (el, mod) => {
  const t = theme(), inside = choose !== null && panelShows() === mod;
  return el.when(inside || isOpen(mod), (el) => el.bg(t.selected).text_color(t.foreground))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => {
      // The second click of a double-click would close it again.
      if ((e?.click_count ?? 1) > 1) return;
      if (inside) choose(null, cx);
      else if (isOpen(mod)) ask(mod, "window", { close: true });
      else if (choose && isDocked(mod)) choose(mod, cx);
      else openWindow(mod);
    })
    .when(choose !== null && canDock(mod), (el) => el.on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "herdr-files-dock", kind: "popup", width: 200, height: 72, props: { tool: mod } });
    }));
};
