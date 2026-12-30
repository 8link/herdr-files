// The Drawer: notes, kept apart for each space, and prompts to use again, which can be put into any terminal or sent to an agent.
// Both are on this computer only (see drawer.js) and saved while you type.
// Props (optional): { space: the id of the space whose notes to show }, and what about() gives when the window is docked or floats.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState } from "gpui-base";
import { props, closeOverlay, theme, settings, checking, shared, setShared, spaces, exec, appHome, readTextFile, writeTextFile } from "herdr";
import { KINDS, fileOf, newId, isBlank, titleOf, aboutOf, load, update, put, edit, twice, listed, fieldsOf, filled, typed, send } from "./drawer.js";
import { targets, targetOf, insert } from "./targets.js";
import { inPanel, stayInPanel, goesToPanel, hidePanel, measured, ROOM, BARE, dockButton, closeButton, titleBar } from "./dock.js";

const MOD = "herdr-files-drawer", SIDE = 268, CHANGED = "herdr-files.drawer-changed", ALL = "*";
const DISK = { read: (path) => readTextFile(path), write: writeTextFile };
// The note last open in each space, and what was last filled in for each field.
const LAST = new Map(), VALUES = {};
const message = (e) => String(e?.message ?? e);
const shownSpace = () => spaces().find((s) => s.active)?.id ?? null;
const two = (n) => String(n).padStart(2, "0");
const day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const when = (ms) => {
  const d = new Date(ms);
  return day(d) === day(new Date()) ? `${two(d.getHours())}:${two(d.getMinutes())}` : day(d);
};

export default class Drawer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.docked = inPanel();
    this.room = ROOM;
    this.items = { notes: null, prompts: null };
    this.kind = "notes";
    this.space = null;        // whose notes, or ALL
    this.query = "";
    this.file = null;         // the open item: { id, item, base, name, editor, changed, dirty, isNew }
    this.view = null;         // instead of the list or the item: "spaces", "deleted", "target", "fill"
    this.fill = null;         // { how, text, fields: [{ name, input }] }
    this.target = null;       // the chosen terminal's address; null: the one in use
    this.busy = this.error = this.note = null;
    this.seen = shared(CHANGED);
    this.search = InputState.new({ placeholder: "Search" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    if (checking()) return;
    if (this.docked) stayInPanel(MOD, this, cx);
    else {
      if (this.moved = goesToPanel(MOD, cx)) return;
      this.handle.focus();
      this.begin(cx, props() ?? {});
    }
    cx.spawn((cx) => this.watch(cx));
  }

  // A window opened in the panel changes with the space, but not while something is being written.
  get free() { return !this.busy && !this.file?.dirty && !this.fill; }
  get wait() { return this.busy || this.fill ? "Finish this first" : null; }
  get narrow() { return this.docked && this.room.width < 640; }

  about() {
    const { file } = this;
    return { kind: this.kind, space: this.space, id: file?.id ?? null, target: this.target,
      draft: file?.dirty ? { item: this.mine(), base: file.base } : null };
  }

  begin(cx, about) {
    const space = about.space ?? shownSpace(), other = space !== this.space;
    this.kind = about.kind ?? (about.space ? "notes" : this.kind);
    this.space = space;
    if (about.target) this.target = about.target;
    this.error = null;
    this.view = null;
    // A prompt is not of a space, so it stays.
    if (this.file && this.kind === "notes" && other) this.shut();
    this.reload(cx).then(() => {
      if (this.space !== space || this.file) return;
      if (about.draft) this.open(cx, about.draft.item, about.draft.base);
      else {
        const id = "id" in about ? about.id : this.kind === "notes" ? LAST.get(space) : null, found = id && this.items[this.kind]?.find((x) => x.id === id && !x.deleted);
        if (found) this.open(cx, found, found);
      }
    });
    cx.notify();
  }

  path(kind) { return fileOf(appHome(), kind); }

  async reload(cx) {
    this.seen = shared(CHANGED);
    for (const kind of KINDS) {
      try { this.items[kind] = await load(DISK, this.path(kind)); } catch (e) { this.error = `Cannot read your ${kind}: ${message(e)}`; }
    }
    this.follow();
    cx.notify();
  }

  // The open item as another window left it.
  follow() {
    const { file } = this;
    if (!file || file.dirty || file.isNew) return;
    const now = this.items[file.kind]?.find((x) => x.id === file.id && !x.deleted);
    if (!now) return this.shut();
    file.item = now;
    if (now.name === file.base.name && now.text === file.base.text) return;
    file.base = { name: now.name, text: now.text };
    if (file.name.value() !== now.name) file.name.set_value(now.name);
    if (file.editor.value() !== now.text) file.editor.set_value(now.text);
  }

  // Saves what was typed, half a second after the last key, and looks whether another window changed something.
  async watch(cx) {
    for (let told = null, at = 0; ;) {
      await cx.sleep(250);
      const { file } = this;
      // What was done is not news for long.
      if (this.note !== told) { told = this.note; at = Date.now(); }
      else if (told && Date.now() - at > 8000) { this.note = null; cx.notify(); }
      if (file?.dirty && Date.now() - file.changed >= 500) await this.save(cx);
      else if (!this.busy && shared(CHANGED) !== this.seen) await this.reload(cx);
    }
  }

  // Herdr calls this when the window goes away.
  async close(cx) { if (this.file?.dirty) await this.save(cx); }

  mine() {
    const { file } = this;
    return { ...file.item, name: file.name.value(), text: file.editor.value() };
  }

  async change(cx, kind, what) {
    const { items, result } = await update(DISK, this.path(kind), what);
    this.items[kind] = items;
    this.seen = Date.now() + Math.random();
    setShared(CHANGED, this.seen);
    cx?.notify();
    return result;
  }

  // One at a time. True when nothing is left to save.
  async save(cx) {
    const { file } = this;
    if (!file) return true;
    while (file.saving) await file.saving;
    if (!file.dirty) return true;
    const mine = this.mine();
    // An emptied one keeps what it had until it is left.
    if (isBlank(mine)) { file.changed = Infinity; return true; }
    file.saving = (async () => {
      try {
        const kept = await this.change(cx, file.kind, (items) => put(items, mine, file.isNew ? null : file.base));
        if (kept.id !== file.id) this.note = "It was changed in another place meanwhile. Both are kept.";
        Object.assign(file, { id: kept.id, item: kept, isNew: false, base: { name: mine.name, text: mine.text } });
        if (kept.id !== mine.id) { file.base.name = kept.name; file.name.set_value(kept.name); }
        file.dirty = file.name.value() !== file.base.name || file.editor.value() !== file.base.text;
        if (file.failed) this.error = null;
        file.failed = false;
        this.remember();
      } catch (e) {
        // Tried again in a while.
        Object.assign(file, { failed: true, changed: Date.now() + 5000 });
        this.error = `Not saved: ${message(e)}`;
      }
    })();
    await file.saving;
    file.saving = null;
    cx?.notify();
    return !file.dirty;
  }

  remember() { if (this.file?.kind === "notes" && this.space !== ALL) LAST.set(this.space, this.file.id); }

  /** Opens an item. `base`: how it is on disk, null for a new one. */
  open(cx, item, base) {
    const t = theme(), { kind } = this;
    const file = { id: item.id, kind, item, base: base ? { name: base.name, text: base.text } : { name: "", text: "" }, isNew: !base, changed: 0, dirty: false, saving: null, failed: false };
    file.name = InputState.new({ value: item.name, placeholder: kind === "notes" ? "Title (or the first line)" : "Name (or the first line)" });
    file.editor = EditorState.new({ value: item.text, language: "markdown", folding: false, soft_wrap: true, line_numbers: false,
      syntax: { heading: t.ansi4, strong: t.foreground, list: t.ansi5, code: t.ansi2, quote: t.dim, link: t.ansi6, keyword: t.ansi5, string: t.ansi2, comment: t.dim } });
    const typing = (_e, cx) => {
      const was = file.dirty;
      if (!file.failed) this.error = null;
      file.dirty = file.name.value() !== file.base.name || file.editor.value() !== file.base.text;
      file.changed = Date.now();
      if (file.dirty !== was || file.name.value() !== file.shownName) { file.shownName = file.name.value(); cx.notify(); }
    };
    file.name.on("change", typing);
    file.name.on("submit", () => file.editor.focus());
    file.editor.on("change", typing);
    this.file = file;
    Object.assign(this, { view: null, note: null });
    typing(null, cx);
    this.remember();
    if (!this.docked || file.isNew) (kind === "prompts" && file.isNew ? file.name : file.editor).focus();
    cx.notify();
  }

  shut() {
    const { file } = this;
    if (!file) return;
    this.file = null;
    file.name.release();
    file.editor.release();
  }

  // Saves the open item, then does `next`. Stays when it can't be saved.
  leave(cx, next) {
    cx.spawn(async (cx) => {
      const { file } = this;
      if (file) {
        if (!(await this.save(cx))) return;
        if (this.file !== file) return;
        // Emptied by hand: gone from the list, and back from Deleted as it was.
        if (!file.isNew && isBlank(this.mine())) await this.change(cx, file.kind, (items) => edit(items, file.id, { deleted: Date.now() })).catch((e) => { this.error = message(e); });
        this.shut();
        this.handle.focus();
      }
      next?.(cx);
      cx.notify();
    });
  }

  back(cx) { LAST.delete(this.space); this.leave(cx); }

  add(cx) {
    this.leave(cx, (cx) => {
      const space = this.space === ALL ? shownSpace() : this.space;
      this.search.set_value("");
      this.query = "";
      this.open(cx, { id: newId(), name: "", text: "", ...(this.kind === "notes" ? { space, where: this.nameOf(space) } : {}) }, null);
    });
  }

  // Changes items without opening them.
  act(cx, what, then = null) {
    const { kind } = this;
    cx.spawn(async (cx) => {
      this.error = null;
      try { const result = await this.change(cx, kind, what); this.follow(); then?.(result, cx); } catch (e) { this.error = message(e); }
      cx.notify();
    });
  }

  remove(cx) {
    const { file } = this;
    if (file.isNew && !file.dirty) { this.shut(); return cx.notify(); }
    cx.spawn(async (cx) => {
      if (!(await this.save(cx)) || this.file !== file) return;
      LAST.delete(this.space);
      this.shut();
      this.act(cx, (items) => edit(items, file.id, { deleted: Date.now() }), () => { this.note = "Deleted. It is in Deleted, below the list."; });
    });
  }

  nameOf(id) { return spaces().find((s) => s.id === id)?.name ?? this.items.notes?.findLast((x) => x.space === id && x.where)?.where ?? "A closed space"; }

  // `how`: "copy", "insert" or "send". Asks for the fields of a prompt first.
  use(cx, how, text = null) {
    const { file } = this;
    if (!file || this.busy) return;
    this.error = this.note = null;
    const at = targetOf(targets(), this.target), raw = text ?? file.editor.value();
    if (!typed(raw).trim()) { this.error = "There is no text yet."; return cx.notify(); }
    const names = text === null && file.kind === "prompts" ? fieldsOf(raw) : [];
    if (names.length) {
      const known = { space: at?.spaceName, folder: at?.cwd, branch: at?.branch, machine: at?.machine ?? "this computer", date: day(new Date()) };
      const fields = names.map((name) => ({ name, input: InputState.new({ value: known[name.toLowerCase()] ?? VALUES[name] ?? "", placeholder: name }) }));
      this.fill = { how, raw, fields };
      fields.forEach((f, i) => f.input.on("submit", (_e, cx) => (fields[i + 1] ? fields[i + 1].input.focus() : this.fillIn(cx))));
      this.view = "fill";
      fields[0].input.focus();
      return cx.notify();
    }
    if (how === "copy") {
      cx.write_to_clipboard(raw);
      this.note = "Copied.";
      return cx.notify();
    }
    if (!at) { this.error = "There is no terminal to put it into."; return cx.notify(); }
    if (how === "send" && !at.agent) return;
    this.busy = how === "send" ? `Sending to ${at.name}… It waits while a text there is not finished.` : "Inserting…";
    cx.notify();
    cx.spawn(async (cx) => {
      let done = null;
      try {
        await this.save(cx);
        if (how === "send") await send(exec, at.address, typed(raw));
        else done = await insert(cx, at, raw);
        this.note = how === "send" ? `Sent to ${at.name} in ${at.spaceName}.` : done === "copied" ? "Copied. A terminal could run several lines right away, so paste them yourself." : `Inserted into ${at.name}.`;
        if (file.kind === "prompts" && !file.isNew) await this.change(cx, "prompts", (items) => { edit(items, file.id, { used: Date.now() }); }).catch(() => {});
      } catch (e) { this.error = `Not ${how === "send" ? "sent" : "inserted"}: ${message(e)}`; }
      this.busy = null;
      cx.notify();
      // Out of the way: the next thing is to go on writing in the terminal.
      if (done === "pasted" && !this.docked) closeOverlay(props().overlay);
    });
  }

  fillIn(cx) {
    const { how, raw, fields } = this.fill, values = Object.fromEntries(fields.map((f) => [f.name, f.input.value()]));
    Object.assign(VALUES, values);
    this.unfill();
    this.use(cx, how, filled(raw, values));
  }

  unfill() {
    for (const f of this.fill?.fields ?? []) f.input.release();
    this.fill = this.view = null;
    this.handle.focus();
  }

  render(_cx) {
    if (this.moved) return div();
    const t = theme(), { file, docked, kind, narrow } = this, zoom = Number(settings()?.zoom) || 1, port = globalThis.window.viewport_size();
    const width = docked ? this.room.width : Math.min(840, port.width / zoom - 24), height = Math.min(600, port.height / zoom - 24);
    const bare = docked && width < BARE, pad = docked ? 12 : 16, idle = !this.busy;
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const glyph = (name, size = 15, color = t.muted) => svg(`mods/${MOD}/${name}.svg`).size(size).flex_none().text_color(color);
    const quiet = (text) => div().text_size(12).text_color(t.muted).child(text);
    const button = (id, label, enabled, primary, onClick, tip = null) => hold(h_flex().id(id)).h(30).px(12).flex_none().items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
      .when(!enabled, (el) => el.opacity(0.45)).child(label);
    const small = (id, name, tip, onClick, on = false) => hold(h_flex().id(id)).size(28).flex_none().items_center().justify_center().rounded(7).cursor_pointer()
      .accessibility_label(tip).tooltip(tip).hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)).child(glyph(name, 15, on ? t.accent : t.muted));
    const row = (id, on, onClick) => hold(h_flex().id(id)).flex_none().px(8).py(6).gap(8).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover))).on_click((_e, cx) => onClick(cx));
    const scroll = (id) => hold(v_flex().id(id)).flex_1().min_h(0).gap(2).overflow_y_scrollbar();
    const field = (state) => Input.new(state).h(32).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_color(t.foreground);
    const face = (x, size) => (!x.icon ? glyph("terminal", size) : x.tint ? svg(x.icon).size(size).flex_none().text_color(t.foreground) : image(x.icon).w(size).h(size).flex_none());
    const heading = (text) => div().flex_none().px(8).pt(8).pb(3).text_size(11).text_color(t.dim).truncate().child(text);

    const items = this.items[kind], space = kind === "notes" && this.space !== ALL ? this.space : null, gone = this.view === "deleted";
    const list = listed(items ?? [], { query: this.query, space, deleted: gone });
    const many = (which) => (this.items[which] ?? []).filter((x) => !x.deleted && (which === "prompts" || this.space === ALL || x.space === this.space)).length;
    const lost = (items ?? []).filter((x) => x.deleted && (space === null || x.space === space)).length;
    const choose = (id, cx) => { if (id !== kind) this.leave(cx, () => { this.kind = id; this.view = null; this.error = this.note = null; }); };
    const all = targets(), target = targetOf(all, this.target);

    const tabs = h_flex().flex_none().gap(4).items_center().children([["notes", "Notes"], ["prompts", "Prompts"]].map(([id, label]) => hold(h_flex().id(`drawer-${id}`)).h(28).px(10).gap(6).items_center().rounded(7).cursor_pointer()
      .when(id === kind, (el) => el.bg(t.selected)).when(id !== kind, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => choose(id, cx)).child(label).child(div().text_size(11).text_color(t.dim).child(String(many(id))))));

    const line = (x) => row(`item-${x.id}`, file?.id === x.id, (cx) => { if (file?.id !== x.id) this.leave(cx, (cx) => { const now = this.items[kind]?.find((y) => y.id === x.id && !y.deleted); if (now) this.open(cx, now, now); }); })
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).truncate().child(titleOf(x))).when(Boolean(x.pinned), (el) => el.child(glyph("pin", 12, t.accent))).child(div().flex_none().text_size(11).text_color(t.dim).child(when(x.changed ?? 0))))
        .child(div().truncate().text_size(12).text_color(t.muted).child((kind === "notes" && this.space === ALL ? [this.nameOf(x.space), aboutOf(x)].filter(Boolean).join("  ·  ") : aboutOf(x) || " "))));
    const goneLine = (x) => h_flex().id(`gone-${x.id}`).flex_none().px(8).py(6).gap(8).items_center()
      .child(v_flex().flex_1().min_w(0).child(div().truncate().child(titleOf(x))).child(div().truncate().text_size(12).text_color(t.muted).child(`Deleted ${when(x.deleted)}`)))
      .child(button(`restore-${x.id}`, "Restore", true, false, (cx) => this.act(cx, (all) => { edit(all, x.id, { deleted: null }); }, () => { if (lost === 1) this.view = null; })));

    const empty = this.query ? "Nothing found." : gone ? "Nothing here." : kind === "notes" ? "No notes in this space yet. New makes one. Everything is saved while you type."
      : "Keep the prompts you use again and again here. New makes one. {{file}} in a prompt is a field: you are asked for it each time.";
    const listPane = (full) => v_flex().flex_none().gap(8).p(full ? 0 : 8).when(full, (el) => el.w_full().h_full()).when(!full, (el) => el.w(SIDE).h_full().border_r_1().border_color(t.border))
      .when(kind === "notes" && !gone, (el) => el.child(hold(h_flex().id("drawer-space")).h(30).px(9).gap(6).flex_none().items_center().rounded(8).border_1().border_color(t.input).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip("Whose notes to show").on_click((_e, cx) => this.leave(cx, () => { this.view = "spaces"; }))
        .child(div().flex_1().min_w(0).truncate().child(this.space === ALL ? "All spaces" : `Space: ${this.nameOf(this.space)}`)).child(glyph("chevron", 13))))
      .when(!gone, (el) => el.child(h_flex().flex_none().gap(6).items_center().child(hold(div().id("drawer-search")).flex_1().min_w(0).child(field(this.search).h(30)))
        .child(hold(h_flex().id("drawer-new")).h(30).px(10).gap(5).flex_none().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).cursor_pointer().hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.add(cx)).child(glyph("plus", 14, t.solid_foreground)).child("New"))))
      .when(gone, (el) => el.child(h_flex().flex_none().gap(6).items_center().child(small("gone-back", "back", "Back", (cx) => { this.view = null; cx.notify(); })).child(div().flex_1().min_w(0).truncate().child("Deleted"))
        .when(list.length > 0, (el) => el.child(button("gone-empty", "Delete for good", true, false, (cx) => this.act(cx, (all) => { for (const x of listed(all, { query: this.query, space, deleted: true })) all.splice(all.indexOf(x), 1); }, () => { this.view = null; }))))))
      .child(scroll("drawer-list").children(list.slice(0, 300).map(gone ? goneLine : line))
        .when(items !== null && !list.length, (el) => el.child(div().p(8).child(quiet(empty)))))
      .when(!gone && lost > 0, (el) => el.child(hold(h_flex().id("drawer-deleted")).h(26).px(8).gap(6).flex_none().items_center().rounded(7).cursor_pointer().text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.leave(cx, () => { this.view = "deleted"; })).child(glyph("trash", 13)).child(`Deleted (${lost})`)));

    // Open spaces, then closed ones that still have notes.
    const spacesPane = () => {
      const open = spaces(), notes = (this.items.notes ?? []).filter((x) => !x.deleted), closed = [...new Set(notes.map((x) => x.space))].filter((id) => !open.some((s) => s.id === id));
      const one = (id, name, count) => row(`space-${id}`, id === this.space, (cx) => { this.space = id; this.view = null; cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().child(name)).child(quiet(String(count)));
      return v_flex().size_full().gap(6).child(h_flex().flex_none().gap(6).items_center().child(small("spaces-back", "back", "Back", (cx) => { this.view = null; cx.notify(); })).child("Whose notes to show"))
        .child(scroll("drawer-spaces").child(one(ALL, "All spaces", notes.length)).children(open.map((s) => one(s.id, s.machine ? `${s.name}  ·  ${s.machine}` : s.name, notes.filter((x) => x.space === s.id).length)))
          .when(closed.length > 0, (el) => el.child(heading("Not open now")).children(closed.map((id) => one(id, this.nameOf(id), notes.filter((x) => x.space === id).length)))));
    };

    const state = { working: "working", blocked: "waiting for an answer", done: "done", idle: "idle" };
    const targetPane = () => {
      const groups = spaces().map((s) => [s, all.filter((x) => x.space === s.id)]).filter(([, some]) => some.length);
      return v_flex().size_full().gap(6).child(h_flex().flex_none().gap(6).items_center().child(small("target-back", "back", "Back", (cx) => { this.view = null; cx.notify(); })).child("Where should it go?"))
        .child(scroll("drawer-targets").children(groups.flatMap(([s, some]) => [heading(s.machine ? `${s.name}  ·  ${s.machine}` : s.name),
          ...some.map((x) => row(`target-${x.pane}`, x.address === target?.address, (cx) => { this.target = x.address; this.view = null; cx.notify(); }).child(face(x, 16))
            .child(div().flex_1().min_w(0).truncate().child(x.tabs > 1 ? `${x.name}  ·  tab ${x.tab}` : x.name)).child(quiet(state[x.status] ?? "")))])));
    };

    const fillPane = () => v_flex().size_full().gap(8).child(div().flex_none().font_semibold().child("Fill in the fields"))
      .child(scroll("drawer-fill").gap(8).children(this.fill.fields.map((f, i) => v_flex().flex_none().gap(4).child(quiet(f.name)).child(hold(div().id(`fill-${i}`)).child(field(f.input)))))
        .child(quiet("One left empty stays as it is written.")))
      .child(h_flex().flex_none().gap(8).justify_end().child(button("fill-cancel", "Cancel", true, false, (cx) => { this.unfill(); cx.notify(); }))
        .child(button("fill-go", { copy: "Copy", insert: "Insert", send: "Send" }[this.fill.how], true, true, (cx) => this.fillIn(cx))));

    const filePane = () => {
      const here = shownSpace(), away = kind === "notes" && here && file.item.space !== here, saved = file.dirty ? (file.failed ? "Not saved" : "Saving…") : file.isNew ? "" : `Saved ${when(file.item.changed ?? 0)}`;
      return v_flex().size_full().gap(8)
        .child(h_flex().flex_none().gap(4).items_center()
          .when(narrow, (el) => el.child(small("item-back", "back", "Back to the list", (cx) => this.back(cx))))
          .child(hold(div().id("item-name")).flex_1().min_w(0).child(field(file.name).h(30)))
          .when(!file.isNew, (el) => el
            .child(small("item-pin", "pin", file.item.pinned ? "Don't keep it at the top" : "Keep it at the top", (cx) => this.act(cx, (all) => { edit(all, file.id, { pinned: file.item.pinned ? null : true }); }), Boolean(file.item.pinned)))
            .child(small("item-twice", "twice", "Duplicate", (cx) => this.leave(cx, (cx) => this.act(cx, (all) => twice(all, file.id), (copy, cx) => { if (copy) this.open(cx, copy, copy); })))))
          .child(small("item-delete", "trash", "Delete", (cx) => this.remove(cx))))
        .child(hold(div().id("item-body")).flex_1().min_h(0).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_hidden().child(Editor.new(file.editor).size_full().text_color(t.foreground)))
        .child(h_flex().flex_none().gap(8).items_center().child(div().flex_none().text_size(12).text_color(file.failed ? t.ansi1 : t.dim).child(saved || " ")).child(div().flex_1())
          .when(file.failed, (el) => el.child(hold(div().id("item-discard")).flex_none().text_size(12).text_color(t.accent).cursor_pointer().on_click((_e, cx) => { this.shut(); this.error = null; cx.notify(); }).child("Discard my changes")))
          .when(Boolean(away) && !file.isNew, (el) => el.child(hold(div().id("item-move")).min_w(0).truncate().text_size(12).text_color(t.accent).cursor_pointer()
            .on_click((_e, cx) => this.act(cx, (all) => { edit(all, file.id, { space: here, where: this.nameOf(here) }); }, () => { this.space = here; this.remember(); this.note = `Moved to ${this.nameOf(here)}.`; })).child(`Move to ${this.nameOf(here)}`))))
        .child((narrow ? v_flex() : h_flex()).flex_none().gap(8)
          .child(hold(h_flex().id("item-target")).h(30).px(9).gap(7).min_w(0).when(!narrow, (el) => el.flex_1()).items_center().rounded(8).border_1().border_color(t.input).cursor_pointer().hover((s) => s.bg(t.hover))
            .tooltip("Where Insert and Send put it").on_click((_e, cx) => { this.view = "target"; cx.notify(); })
            .children(target ? [face(target, 15)] : []).child(div().flex_1().min_w(0).truncate().child(target ? `${target.name}  ·  ${target.spaceName}` : "No terminal")).child(glyph("chevron", 13)))
          .child(h_flex().flex_none().gap(8).justify_end()
            .child(button("item-copy", "Copy", idle, false, (cx) => this.use(cx, "copy")))
            .child(button("item-insert", "Insert", idle && Boolean(target), !target?.agent, (cx) => this.use(cx, "insert"), "Put it at the cursor, without Enter"))
            .child(button("item-send", "Send", idle && Boolean(target?.agent), Boolean(target?.agent), (cx) => this.use(cx, "send"), target && !target.agent ? "Only to an AI agent: a terminal would run it as commands" : "Put it in and press Enter"))));
    };

    const inside = this.view === "spaces" ? spacesPane : this.view === "target" ? targetPane : this.view === "fill" ? fillPane : null;
    const hint = () => div().size_full().flex().items_center().justify_center().p(20).child(quiet(kind === "notes" ? "Choose a note, or make a new one." : "Choose a prompt, or make a new one."));
    const body = narrow ? div().flex_1().min_h(0).child(inside ? inside() : file ? filePane() : listPane(true))
      : h_flex().flex_1().min_h(0).rounded(9).border_1().border_color(t.border).overflow_hidden()
        .child(this.view === "spaces" ? v_flex().flex_none().w(SIDE).h_full().p(8).border_r_1().border_color(t.border).child(spacesPane()) : listPane(false))
        .child(div().flex_1().min_w(0).h_full().p(10).child(inside && this.view !== "spaces" ? inside() : file ? filePane() : hint()));
    const says = this.error ?? this.busy ?? this.note;
    const told = () => div().flex_none().text_size(12).text_color(this.error ? t.ansi1 : this.busy ? t.dim : t.ansi2).child(says ?? " ");
    const shutWindow = (cx) => (docked ? this.leaveHidden(cx) : this.leave(cx, () => closeOverlay(props().overlay)));
    const frame = (el) => (docked ? measured(el, this) : el.w(width).h(height).flex_none().bg(t.popover));
    return frame(v_flex().id("herdr-files-drawer-window")).track_focus(this.handle).p(pad).gap(10).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        const main = e.modifiers?.control || e.modifiers?.platform;
        if (main && e.key === "enter" && file && !this.view) { cx.stop_propagation(); return this.use(cx, target?.agent ? "send" : "insert"); }
        if (e.key !== "escape") return;
        cx.stop_propagation();
        if (this.view === "fill") { this.unfill(); cx.notify(); }
        else if (this.view) { this.view = null; cx.notify(); }
        else if (file && narrow) this.back(cx);
        else if (!docked) shutWindow(cx);
      })
      .child(titleBar(h_flex().id("drawer-title"), MOD, () => this.about(), this.wait).flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(docked ? 14 : 15).font_semibold().child("Drawer"))
        .children([dockButton(MOD, () => this.about(), this.wait, bare), closeButton("drawer-close", shutWindow, bare)].filter(Boolean)))
      // Up here it does not move the buttons.
      .child(narrow ? tabs : h_flex().flex_none().gap(12).items_center().child(tabs).child(told().flex_1().min_w(0).truncate().text_right()))
      .child(body)
      .when(narrow && Boolean(says), (el) => el.child(told()));
  }

  // In the panel the open item stays, and is saved.
  leaveHidden(cx) { cx.spawn((cx) => this.save(cx)); hidePanel(); }
}
