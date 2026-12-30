// How full the disks of the shown workspace's machine are, and which folders take the space.
// Props (optional): { space: an id }, for another workspace than the shown one; { chosen, inner }, the folder to show.
// With `docked` it is the copy in Herdr's right panel, which changes with the shown workspace.
// The disks show at once. Measuring folders takes time, so only a button starts it.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, checking, spaces } from "herdr";
import { diskOf, disksOf, measure, inside, projectFolder, sizeText, isLow } from "./disk.js";
import { diskHost } from "./disk-button.js";
import { workspace } from "./workspace.js";
import { inPanel, stayInPanel, passedOn, keepWindow, gone, openTool, hidePanel, measured, sizeOf, resizable, ROOM, NARROW, BARE, dockButton, closeButton, titleBar, patience } from "./dock.js";

const SIZE = { key: "herdr-files.size.disk", start: { width: 600, height: 680 }, least: { width: 380, height: 420 } };
const message = (e) => String(e?.message ?? e);
// What was measured, by machine and folder: { found, at }. Kept while Herdr runs, as it took time.
const known = new Map();
const time = (at) => { const d = new Date(at), two = (n) => String(n).padStart(2, "0"); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

export default class DiskSpace extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.docked = inPanel();
    this.room = ROOM;      // the size of the panel, when docked
    this.reset();
    if (checking()) return;
    this.calm = patience(cx);
    if (this.docked) return stayInPanel("herdr-files-disk", this, cx);
    if (this.moved = passedOn("herdr-files-disk", cx)) return;
    keepWindow("herdr-files-disk", this, cx);
    this.handle.focus();
    this.begin(cx, props() ?? {});
  }

  reset() {
    this.disks = null;     // [{ name, free, total }]
    this.own = null;       // the name of the workspace's disk
    this.project = null;   // the workspace's folder
    this.chosen = null;    // the folder to measure: the workspace's, or a disk
    this.inner = "";       // the folder shown in it, like "src/ui"
    this.busy = null;      // the folder being measured
    this.error = null;
  }

  get free() { return this.busy === null; }
  get wait() { return this.free ? null : "Wait until it is calculated"; }

  quit() { closeOverlay(props().overlay); }

  // Herdr calls this when the window goes away.
  async close() { gone(this); }

  about() { return { space: this.space, chosen: this.chosen ?? undefined, inner: this.inner }; }

  // Starts, or starts over with something else to show: see the props above.
  begin(cx, { space, chosen, inner }) {
    this.reset();
    // As an id: docked, the shown one may be another by the time it is taken out.
    this.space = space ?? spaces().find((s) => s.active)?.id ?? null;
    const place = this.place = workspace(this.space);
    cx.notify();
    if (!place) { this.error = "Open a workspace first."; return; }
    if (chosen !== undefined) Object.assign(this, { chosen, inner: inner ?? "" });
    this.readDisks(cx);
    cx.spawn(async (cx) => {
      const project = await projectFolder(diskHost(this.calm), place.on, place.folder);
      if (this.place !== place) return;
      this.project = project;
      this.chosen ??= project;
      cx.notify();
    });
  }

  readDisks(cx) {
    const { place } = this, { on, folder } = place;
    cx.spawn(async (cx) => {
      try {
        // The workspace's own may be one that `disksOf` leaves out, or a share that hangs the others.
        const own = await diskOf(diskHost(this.calm), on, folder).catch(() => null);
        if (this.place !== place) return;
        if (own && !this.disks) { this.disks = [own]; cx.notify(); }
        const all = await disksOf(diskHost(this.calm), on);
        if (this.place !== place) return;
        this.own = own?.name ?? null;
        this.disks = own && !all.some((d) => d.name === own.name) ? [own, ...all] : all;
      } catch (e) { if (this.place === place) this.error = message(e); }
      cx.notify();
    });
  }

  key(folder) { return `${this.place.on}\n${folder}`; }

  choose(folder, cx) {
    this.chosen = folder;
    this.inner = "";
    this.error = null;
    cx.notify();
  }

  calculate(cx) {
    if (this.busy !== null || this.chosen === null) return;
    const folder = this.busy = this.chosen, { on } = this.place;
    this.error = null;
    cx.notify();
    this.readDisks(cx);
    cx.spawn(async (cx) => {
      try {
        known.set(this.key(folder), { found: await measure(diskHost(this.calm), on, folder), at: Date.now() });
        if (this.chosen === folder) this.inner = "";
      } catch (e) { this.error = `${folder}: ${message(e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  render(_cx) {
    if (this.moved) return div();
    const t = theme(), { docked, place, chosen, inner } = this, { width, height } = docked ? this.room : sizeOf(this, SIZE);
    const narrow = width < NARROW, bare = docked && width < BARE, pad = docked ? 12 : 16, { wait } = this;
    const length = narrow ? 60 : 120, close = () => (docked ? hidePanel() : this.quit());
    const windows = !place?.on && diskHost((x) => x).windows;
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const button = (id, label, enabled, primary, onClick) =>
      hold(h_flex().id(id)).h(32).px(14).flex_none().items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
        .when(!enabled, (el) => el.opacity(0.45)).child(label);
    // As in the file list: digits of one width, and "B" as wide as "KB".
    const figures = (width, text) => h_flex().w(width).flex_none().justify_end().whitespace_nowrap().font_family("Geist Mono").text_size(11.5).text_color(t.muted).child(text.replace(/ B$/, " B\u00a0"));
    const bar = (share, color) => div().w(length).h(6).flex_none().rounded(3).bg(t.hover)
      .child(div().h(6).w(share ? Math.max(2, length * Math.min(1, share)) : 0).rounded(3).bg(color));
    const icon = (name, color = t.accent) => svg(`mods/herdr-files-disk/${name}.svg`).size(16).flex_none().text_color(color);
    const line = (id, onClick) => h_flex().id(id).h(30).flex_none().px(8).gap(8).items_center().rounded(7)
      .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)));

    const result = chosen !== null ? known.get(this.key(chosen)) : null, shown = result ? inside(result.found, inner) : null;
    const whole = this.project !== null ? known.get(this.key(this.project)) : null;
    const sep = windows ? "\\" : "/";
    const path = chosen === null ? "" : inner ? (chosen.endsWith(sep) ? chosen : chosen + sep) + (windows ? inner.replaceAll("/", "\\") : inner) : chosen;
    const most = shown ? Math.max(1, shown.folders[0]?.size ?? 0, shown.files) : 1;
    const busy = this.busy !== null;

    const frame = (el) => (docked ? measured(el, this) : resizable(el, this, SIZE));
    return frame(v_flex().id("herdr-files-disk")).track_focus(this.handle).p(pad).gap(10).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        if (!docked) close();
      })
      .child(titleBar(h_flex().id("disk-title"), "herdr-files-disk", () => this.about(), wait).flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(docked ? 14 : 15).font_semibold().child(`Disk space on ${place?.on ?? "this computer"}`))
        .children([dockButton("herdr-files-disk", () => this.about(), wait, bare), closeButton("disk-close", close, bare)].filter(Boolean)))
      .child(hold(v_flex().id("disk-places")).flex_none().h(Math.min(242, docked ? 242 : height - 260, 14 + 66 * (this.disks?.length ?? 1) + (this.project !== null ? 30 : 0))).p(6).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_y_scrollbar()
        .children((this.disks ?? []).map((d) => {
          const low = isLow(d), used = d.total - d.free, room = width - 2 * pad - 30, color = low ? t.ansi1 : t.accent;
          const part = (dot, name, bytes) => h_flex().gap(6).items_center().child(div().size(8).flex_none().rounded(4).bg(dot))
            .child(div().text_color(t.muted).child(name)).child(div().font_medium().child(sizeText(bytes))).child(div().text_color(t.muted).child(`${Math.round((100 * bytes) / d.total)}%`));
          return v_flex().id(`disk-of-${d.name}`).h(66).flex_none().px(8).gap(6).justify_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(d.name, cx)).when(chosen === d.name && chosen !== this.project, (el) => el.bg(t.selected))
            .child(h_flex().gap(8).items_center()
              .child(icon("disk", low ? t.ansi1 : t.muted))
              .child(div().flex_1().min_w(0).truncate().child(d.name === "/" ? "/  (whole system)" : d.name))
              .child(div().flex_none().text_size(12).text_color(t.muted).child(`${sizeText(d.total)} in all`)))
            // Used from the left, free is the rest.
            .child(h_flex().w(room).h(8).rounded(4).overflow_hidden().bg(t.ansi2)
              .child(div().h(8).w(Math.max(used ? 2 : 0, (room * used) / d.total)).flex_none().bg(color)))
            .child(h_flex().text_size(12).justify_between().child(part(color, "Used", used)).child(part(t.ansi2, "Free", d.free)));
        }))
        .when(!this.disks, (el) => el.child(div().p(8).text_color(t.dim).child(this.error ? "" : "Reading the disks…")))
        .when(this.project !== null, (el) => el.child(line("disk-workspace", (cx) => this.choose(this.project, cx)).when(chosen === this.project, (el) => el.bg(t.selected))
          .child(icon("folder"))
          .child(div().flex_1().min_w(0).truncate().child(`This workspace: ${place.name}`))
          .child(div().flex_none().text_color(t.muted).child(whole ? sizeText(whole.found.sizes.get("")) : "not calculated yet")))))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_ellipsis_start().font_medium().child(path))
          .child(div().text_size(12).text_color(t.muted).child(busy ? (this.busy === chosen ? "Calculating… This can take minutes." : `Calculating ${this.busy}…`)
            : result ? `${shown ? sizeText(shown.size) : ""}${shown ? ", " : ""}calculated at ${time(result.at)}` : "Not calculated yet")))
        .child(button("disk-calculate", busy ? "Calculating…" : result ? "Calculate again" : "Calculate", !busy && chosen !== null, !result, (cx) => this.calculate(cx))))
      .child(hold(v_flex().id("disk-list")).flex_1().min_h(0).p(6).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_y_scrollbar()
        .when(Boolean(shown), (el) => el.child(h_flex().h(24).flex_none().px(8).items_center().justify_between().text_size(12).text_color(t.dim).child("Folder").child("Space it takes")))
        .when(Boolean(inner), (el) => el.child(line("disk-up", (cx) => { this.inner = inner.includes("/") ? inner.slice(0, inner.lastIndexOf("/")) : ""; cx.notify(); })
          .child(icon("folder")).child("..")))
        .children((shown?.folders ?? []).map((f) => line(`disk-in-${f.name}`, f.name.includes("\ufffd") ? null : (cx) => { this.inner = inner ? `${inner}/${f.name}` : f.name; cx.notify(); })
          .child(icon("folder")).child(div().flex_1().min_w(0).truncate().child(f.name)).child(bar(f.size / most, t.accent)).child(figures(68, sizeText(f.size)))))
        .when(Boolean(shown), (el) => el.child(line("disk-files", null)
          .child(div().w(16).flex_none()).child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(result.found.cut ? "Files here, and small folders" : "Files here"))
          .child(bar(shown.files / most, t.accent)).child(figures(68, sizeText(shown.files)))))
        // Deeper than was measured.
        .when(Boolean(result) && !shown, (el) => el.child(v_flex().p(8).gap(8).items_start().text_color(t.dim)
          .child("What is in here was not calculated separately.")
          .child(button("disk-deeper", "Calculate this folder", !busy, false, (cx) => { this.choose(path, cx); this.calculate(cx); }))))
        .when(!result, (el) => el.child(div().p(8).text_color(t.dim).child(busy && this.busy === chosen ? docked ? "You can go on working." : "You can leave this window open and go on working." : "Calculate shows which folders take the space."))))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_color(t.ansi1).child(this.error)))
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(result?.found.partial ? "Some folders could not be read and are not counted" : shown ? "Click a folder to look inside" : ""))
        .when(Boolean(place?.terminal), (el) => el.child(button("disk-files-open", "Show files", chosen !== null, false,
          () => openTool("file-transfer", { terminal: place.terminal, folder: path })))));
  }
}
