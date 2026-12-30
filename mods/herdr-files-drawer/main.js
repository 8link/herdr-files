// The Drawer: notes, kept apart for each space, and prompts to use again, which can be put into any terminal or sent to an agent.
// They are saved while you type. Prompts are on this computer (see drawer.js), notes there or in the space's project (see project.js).
// Props (optional): { space: the id of the space whose notes to show }, or what about() gives when the window is docked or floats.
// With { save: { kind, text, space } } it is a small window that asks for a name and keeps the text.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState } from "gpui-base";
import { props, closeOverlay, theme, settings, checking, shared, setShared, spaces, exec, appHome, home, window, readTextFile, writeTextFile, pickFiles, pickFolder } from "herdr";
import { KINDS, fileOf, newId, isBlank, titleOf, aboutOf, load, update, put, edit, twice, listed, fieldsOf, filled, typed, send } from "./drawer.js";
import { pack, unpack, merge, told as sums, typedPath, joined, store } from "./backup.js";
import { look, write, rename, remove, fileName, freeName, toFile, pathOf } from "./project.js";
import { targets, targetOf, insert, projectPlace, projectHost } from "./targets.js";
import { inPanel, stayInPanel, passedOn, keepWindow, gone, hidePanel, panelShows, measured, sizeOf, resizable, ROOM, BARE, dockButton, closeButton, titleBar, patience } from "./dock.js";

const MOD = "herdr-files-drawer", SIDE = 268, CHANGED = "herdr-files.drawer-changed", ALL = "*";
const SIZE = { key: "herdr-files.size.drawer", start: { width: 840, height: 600 }, least: { width: 420, height: 400 } };
// "Save as note" is as high as the text, until it is given another size.
const ASK_SIZE = { key: "herdr-files.size.drawer-save", start: { width: 460, height: null }, least: { width: 360, height: 260 } };
const DISK = { read: (path) => readTextFile(path), write: writeTextFile };
// The note last open in each space, and what was last filled in for each field.
const LAST = new Map(), VALUES = {};
// What the Drawer showed last, and in which space: it opens there again.
const VIEW = "herdr-files.drawer.view";
const message = (e) => String(e?.message ?? e);
const shownSpace = () => spaces().find((s) => s.active)?.id ?? null;
// The file of a note that was not given a name yet. It gets its first line for one when it is left: before, that is not finished.
const UNNAMED = /^Note \d{4}-\d\d-\d\d \d\d-\d\d( \(\d+\))?$/;
// What stands in the field for the name.
const named = (item) => (item.auto ? "" : item.name);
const DRAFT = "herdr-files.drawer.draft";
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
    this.place = "all";       // which of them: "all", "computer" or "project"
    this.projects = new Map(); // a space's id -> { on, root, home, items, big, error, at, wait, turn }: the notes in its project
    this.asked = null;        // for props.save: { kind, text, place, input, done }
    this.query = "";
    this.file = null;         // the open item: { id, item, base, name, editor, changed, dirty, isNew }
    this.view = null;         // instead of the list or the item: "spaces", "deleted", "target", "fill", "carry", "backup"
    this.trip = null;         // where the open note is to go: { keep, place, space, query }, while view is "carry"
    this.backup = null;       // for "backup": { folder, file, saved, found: { items, says }, done }
    this.done = null;         // { text, go }: what `go` shows, as long as `note` is that text
    this.fill = null;         // { how, text, fields: [{ name, input }] }
    this.target = null;       // the chosen terminal's address; null: the one in use
    this.busy = this.error = this.note = null;
    this.seen = shared(CHANGED);
    this.search = InputState.new({ placeholder: "Search" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    if (checking()) return;
    this.calm = patience(cx);
    if (props()?.save) this.ask(cx, props().save);
    else if (this.docked) stayInPanel(MOD, this, cx);
    else {
      if (this.moved = passedOn(MOD, cx)) return;
      keepWindow(MOD, this, cx);
      this.handle.focus();
      this.begin(cx, props() ?? {});
    }
    cx.spawn((cx) => this.watch(cx));
  }

  // A window opened in the panel changes with the space, but not while something is being written.
  get free() { return !this.busy && !this.file?.dirty && !this.fill; }
  get wait() { return this.busy || this.fill || this.file?.saving ? "Finish this first" : null; }
  get size() { return this.docked ? this.room : sizeOf(this, SIZE); }
  get narrow() { return this.size.width < 640; }

  about() {
    const { file } = this, draft = file?.dirty ? { item: file.item, base: file.isNew ? null : file.base, typed: { name: file.name.value(), text: file.editor.value() } } : null;
    const about = { kind: this.kind, space: this.space, id: file?.id ?? null, target: this.target, place: this.place, draft };
    // The other window saves it from now on.
    if (draft) { this.shut(); setShared(DRAFT, draft.at = Date.now()); }
    return about;
  }

  begin(cx, about) {
    if ((about.back || !this.docked) && !about.kind && !about.space && !("id" in about)) {
      const was = shared(VIEW), here = shownSpace();
      for (const [space, id] of was?.last ?? []) if (!LAST.has(space)) LAST.set(space, id);
      // Notes are those of the space one is in. A prompt is of all of them.
      if (was) about = was.here === here ? was : was.kind === "prompts" ? { ...was, space: here } : { place: was.place };
    }
    const space = about.space ?? shownSpace(), other = space !== this.space;
    this.kind = about.kind ?? (about.space ? "notes" : this.kind);
    this.space = space;
    if (about.target) this.target = about.target;
    if (about.place) this.place = about.place;
    this.error = null;
    this.view = about.view ?? null;
    if (about.query !== undefined && about.query !== this.query) { this.search.set_value(about.query); this.query = about.query; }
    // The one from the other window takes the place of what is open here, which is saved: see `free`. Else a prompt stays, as it is not of a space.
    if (this.file && ("id" in about || (this.kind === "notes" && other))) this.shut();
    const id = "id" in about ? about.id : this.kind === "notes" ? LAST.get(space) : null;
    const reopen = () => {
      if (this.space !== space || this.file || this.view) return;
      const found = id && this.find(id);
      if (found) this.open(cx, found, found);
    };
    // First, and at once: a window that opens must not wait before it starts a command (see the AI agents window).
    const visit = this.visit(cx);
    // Before anything is read: only this window has it now.
    // Once: a window keeps what it was opened with, also when Herdr loads this file again.
    if (about.draft && shared(DRAFT) === about.draft.at) { setShared(DRAFT, null); this.open(cx, about.draft.item, about.draft.base, about.draft.typed); }
    const coming = this.coming = id ?? null, here = () => { if (this.coming === coming) this.coming = null; };
    this.reload(cx).then(() => { reopen(); if (!id?.startsWith("p:")) here(); });
    if (id?.startsWith("p:")) visit.then(() => { reopen(); here(); });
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

  /** The notes of a space, or of ALL, here and in its project. */
  notesOf(space, place = "all") {
    const here = place === "project" ? [] : (this.items.notes ?? []).filter((x) => !x.deleted && (space === ALL || x.space === space));
    // Two spaces may have one project.
    const there = place === "computer" ? [] : space === ALL ? [...new Map([...this.projects.values()].flatMap((p) => p.items ?? []).map((x) => [x.id, x])).values()] : this.projects.get(space)?.items ?? [];
    return [...here, ...there];
  }

  find(id) { return (this.kind === "notes" ? this.notesOf(ALL) : this.items.prompts ?? []).find((x) => x.id === id && !x.deleted); }

  // Looks at the notes in the project of the shown space, or of all open ones.
  visit(cx) {
    this.visited = Date.now();
    if (this.kind !== "notes") return Promise.resolve();
    // A few at a time: with many spaces on one machine there would be no room for other commands there, see patience().
    const left = this.space === ALL ? spaces().map((s) => s.id) : [this.space];
    // Each in a task of its own: the `cx` of a click is no good any more once something was awaited.
    const some = () => new Promise((done) => cx.spawn(async (cx) => { while (left.length) await this.lookAt(cx, left.shift()); done(); }));
    return Promise.all([some(), some(), some()]);
  }

  /** Reads the notes in a space's project: resolves with its entry of `projects`, or null for a space that is not open. */
  lookAt(cx, space) {
    const at = projectPlace(space), { file } = this;
    if (!at) { this.projects.delete(space); return Promise.resolve(null); }
    const p = this.projects.get(space) ?? { items: null, big: 0, error: null, root: null, home: null, wait: null, at: 0, turn: 0 };
    this.projects.set(space, p);
    if (p.wait && Date.now() - p.at < 40000) return p.wait;
    // While one of its notes is open it stays there, also when the terminal goes to another folder.
    const folder = file?.item.place === "project" && file.item.space === space && file.item.root ? file.item.root : at.folder, { turn } = p;
    p.at = Date.now();
    const wait = p.wait = (async () => {
      try {
        const seen = await look(projectHost(this.calm), at.on, folder);
        // Not what was there before something was written.
        if (turn === p.turn) {
          Object.assign(p, { on: at.on, root: seen.root, home: seen.home, big: seen.big, error: null });
          p.items = seen.notes.map((n) => this.inProject(p, space, n));
        }
      } catch (e) { if (turn === p.turn) p.error = message(e); }
      if (p.wait === wait) p.wait = null;
      this.follow();
      cx.notify();
      return p;
    })();
    return wait;
  }

  inProject(p, space, note) { return { ...note, id: `p:${p.on ?? ""}:${pathOf(p.root, note.name)}`, place: "project", on: p.on, root: p.root, space, where: this.nameOf(space), auto: UNNAMED.test(note.name) }; }

  // Changes something in a project, then looks at it again.
  async touch(cx, space, what) {
    const p = this.projects.get(space);
    p.turn++;
    try { await what(); } finally {
      p.turn++;
      p.wait = null;
      await this.lookAt(cx, space);
      this.seen = Date.now() + Math.random();
      setShared(CHANGED, this.seen);
    }
  }

  async makeFile(cx, space, name, text) {
    const p = await this.lookAt(cx, space);
    if (!p || p.error || !p.root) throw new Error(p?.error ?? "that space is not open");
    const free = freeName(fileName(name), p.items.map((x) => x.name));
    await this.touch(cx, space, () => write(projectHost(this.calm), p.on, p.root, free, null, toFile(text, null)));
    return p.items.find((x) => x.name === free) ?? this.inProject(p, space, { name: free, text, raw: toFile(text, null), changed: Date.now() });
  }

  async renameFile(cx, item, name) {
    const p = this.projects.get(item.space) ?? (await this.lookAt(cx, item.space));
    const free = freeName(fileName(name), (p?.items ?? []).map((x) => x.name).filter((n) => n !== item.name));
    if (free === item.name) return item;
    await this.touch(cx, item.space, () => rename(projectHost(this.calm), item.on, item.root, item.name, free));
    return { ...item, name: free, auto: UNNAMED.test(free), id: item.id.slice(0, -`${item.name}.md`.length) + `${free}.md` };
  }

  // The open note into its file. Resolves with the item as it is then.
  async saveFile(cx, file, mine) {
    const { space } = mine, name = mine.name.trim();
    if (file.isNew) {
      const d = new Date();
      return this.makeFile(cx, space, name || `Note ${day(d)} ${two(d.getHours())}-${two(d.getMinutes())}`, mine.text);
    }
    if (name && mine.name !== file.base.name) file.item = await this.renameFile(cx, file.item, name);
    const { item } = file, raw = toFile(mine.text, item.raw);
    if (raw === item.raw) return item;
    try { await this.touch(cx, space, () => write(projectHost(this.calm), item.on, item.root, item.name, item.raw, raw)); }
    catch (e) {
      if (!e.changed) throw e;
      const there = this.projects.get(space)?.items?.some((x) => x.name === item.name);
      return this.makeFile(cx, space, there ? `${item.name} (my copy)` : item.name, mine.text);
    }
    return { ...item, text: mine.text, raw, changed: Date.now() };
  }

  // The open item as another window, or an agent, left it.
  follow() {
    const { file } = this;
    if (!file || file.dirty || file.isNew || file.saving || file.leaving) return;
    const own = file.item.place === "project", p = own ? this.projects.get(file.item.space) : null;
    if (own && (!p?.items || p.error)) return;
    const now = (own ? p.items : this.items[file.kind])?.find((x) => x.id === file.item.id && !x.deleted), was = file.item;
    if (!now) return this.shut();
    file.item = now;
    if (now.name === was.name && now.text === was.text) return;
    file.base = { name: named(now), text: now.text };
    if (file.name.value() !== named(now)) file.name.set_value(named(now));
    if (file.editor.value() !== now.text) file.editor.set_value(now.text);
  }

  // Saves what was typed, half a second after the last key, and looks whether another window changed something.
  async watch(cx) {
    for (let told = null, at = 0; ;) {
      await cx.sleep(250);
      const { file } = this;
      if (!this.asked && !this.over && !file?.leaving && !file?.isNew && (!this.docked || panelShows() === MOD)) this.keepView();
      // What was done is not news for long.
      if (this.note !== told) { told = this.note; at = Date.now(); }
      else if (told && Date.now() - at > 8000) { this.note = null; cx.notify(); }
      // A file gets its new name when that is typed to the end.
      const rest = file?.item.place === "project" && !file.isNew && file.name.value() !== file.base.name ? 1500 : 500;
      if (file?.dirty && Date.now() - file.changed >= rest) await this.save(cx);
      else if (!this.busy && shared(CHANGED) !== this.seen) { this.visit(cx); await this.reload(cx); }
      // An agent may write there at any time.
      else if (this.kind === "notes" && !this.busy && !file?.dirty && Date.now() - (this.visited ?? 0) > (this.space === ALL ? 20000 : 5000) && (!this.docked || panelShows() === MOD)) this.visit(cx);
    }
  }

  // Herdr calls this when the window goes away.
  async close(cx) { gone(this); if (this.file?.dirty) await this.save(cx); }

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
        const own = mine.place === "project";
        const kept = own ? await this.saveFile(cx, file, mine) : await this.change(cx, file.kind, (items) => put(items, mine, file.isNew ? null : file.base));
        const other = !file.isNew && kept.id !== file.item.id;
        if (other) this.note = "It was changed in another place meanwhile. Both are kept.";
        Object.assign(file, { id: kept.id, item: kept, isNew: false, base: { name: mine.name, text: mine.text } });
        if (other) { file.base.name = kept.name; file.name.set_value(kept.name); }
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

  /** Opens an item. `base`: how it is on disk, null for a new one. `typed`: what was written since, if anything. */
  open(cx, item, base, typed = { name: named(item), text: item.text }) {
    const t = theme(), { kind } = this;
    const file = { id: item.id, kind, item, base: base ? { name: named(base), text: base.text } : { name: "", text: "" }, isNew: !base, changed: 0, dirty: false, saving: null, failed: false };
    file.name = InputState.new({ value: typed.name, placeholder: kind === "notes" ? "Title (or the first line)" : "Name (or the first line)" });
    file.editor = EditorState.new({ value: typed.text, language: "markdown", folding: false, soft_wrap: true, line_numbers: false,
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
        if (this.file !== file || file.leaving) return;
        // It stays open until this is done, though its file has another name by then.
        file.leaving = true;
        // Emptied by hand: gone from the list, and back from Deleted as it was.
        if (!file.isNew && isBlank(this.mine())) await this.bin(cx, file.kind, file.item).catch((e) => { this.error = message(e); });
        else if (file.item.auto) {
          await this.renameFile(cx, file.item, titleOf({ name: "", text: file.item.text })).then((item) => {
            if (LAST.get(this.space) === file.id) LAST.set(this.space, item.id);
            file.item = item;
          }).catch(() => {});
        }
        this.left = file.item.id;
        this.shut();
        this.handle.focus();
      }
      await next?.(cx);
      cx.notify();
    });
  }

  // Remembers what is shown, for the next time. `id`: of the item, where it is being closed.
  keepView(id = this.file?.id ?? this.coming ?? null) {
    const now = { here: shownSpace(), kind: this.kind, space: this.space, place: this.place, id, query: this.query, view: this.view === "deleted" ? this.view : null, last: [...LAST].slice(-50) };
    if (JSON.stringify(now) !== JSON.stringify(shared(VIEW))) setShared(VIEW, now);
  }

  quit(cx) {
    // Leaving closes the item first, and may give its file another name.
    const { file } = this;
    this.keepView();
    this.leave(cx, () => { this.keepView(file ? this.left : null); this.over = true; closeOverlay(props().overlay); });
  }

  back(cx) { LAST.delete(this.space); this.leave(cx); }

  add(cx) {
    this.leave(cx, (cx) => {
      const space = this.space === ALL ? shownSpace() : this.space;
      this.search.set_value("");
      this.query = "";
      // The filter alone is no reason to make the folder .notes: only where notes are kept in the project already.
      const inProject = this.place === "project" && this.projects.get(space)?.items?.length > 0;
      if (this.place === "project" && !inProject) this.place = "all";
      this.open(cx, { id: newId(), name: "", text: "", ...(this.kind === "notes" ? { space, where: this.nameOf(space), ...(inProject ? { place: "project" } : {}) } : {}) }, null);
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
      this.error = null;
      try { await this.bin(cx, file.kind, file.item); this.note = "Deleted. It is in Deleted, below the list."; } catch (e) { this.error = `Not deleted: ${message(e)}`; }
      cx.notify();
    });
  }

  // Into Deleted, which is on this computer also for what was in a project.
  async bin(cx, kind, item) {
    const now = Date.now();
    if (item.place !== "project") return this.change(cx, kind, (items) => edit(items, item.id, { deleted: now }));
    const id = newId();
    await this.change(cx, kind, (items) => { items.push({ id, name: item.name, text: item.text, space: item.space, where: item.where, created: now, changed: item.changed, deleted: now, from: "project" }); });
    try { await this.touch(cx, item.space, () => remove(projectHost(this.calm), item.on, item.root, item.name, item.raw)); }
    catch (e) {
      await this.change(cx, kind, (items) => { items.splice(items.findIndex((x) => x.id === id), 1); });
      throw e;
    }
  }

  duplicate(cx) {
    this.leave(cx, async (cx) => {
      const id = this.left, item = this.find(id);
      if (!item) return;
      try {
        const copy = item.place === "project" ? await this.makeFile(cx, item.space, `${item.name} (copy)`, item.text) : await this.change(cx, this.kind, (all) => twice(all, id));
        if (copy && !this.file) this.open(cx, copy, copy);
      } catch (e) { this.error = message(e); }
      cx.notify();
    });
  }

  // Asks where the open note should go. At first that is the other place of the same space.
  plan(cx) {
    const { item } = this.file, open = spaces(), query = InputState.new({ placeholder: "Search spaces" });
    this.trip = { keep: false, place: item.place === "project" ? "computer" : "project", space: open.some((s) => s.id === item.space) ? item.space : shownSpace(), query };
    query.on("change", (_e, cx) => cx.notify());
    Object.assign(this, { view: "carry", note: null, error: null });
    cx.notify();
  }

  // Takes the open note to another place: { place, space }. `keep`: it stays where it is too.
  carry(cx, to, keep) {
    const { file } = this;
    if (this.busy) return;
    cx.spawn(async (cx) => {
      if (!(await this.save(cx)) || this.file !== file || file.isNew) return;
      const { item } = file, now = Date.now(), name = named(item), where = `${to.place === "project" ? "Project" : "Local"}${to.space === item.space ? "" : ` in ${this.nameOf(to.space)}`}`;
      Object.assign(this, { busy: keep ? "Copying…" : "Moving…", error: null, note: null, view: null });
      cx.notify();
      try {
        if (!item.text.trim() && !name) throw new Error("it is empty");
        const made = to.place === "project" ? await this.makeFile(cx, to.space, titleOf({ name, text: item.text }), item.text)
          : await this.change(cx, "notes", (items) => { items.push({ id: newId(), name, text: item.text, space: to.space, where: this.nameOf(to.space), created: item.created ?? now, changed: item.changed ?? now, ...(item.pinned && !keep ? { pinned: true } : {}) }); return items.at(-1); });
        if (!keep) {
          try {
            if (item.place === "project") await this.touch(cx, item.space, () => remove(projectHost(this.calm), item.on, item.root, item.name, item.raw));
            else await this.change(cx, "notes", (items) => { const at = items.findIndex((x) => x.id === item.id); if (at >= 0) items.splice(at, 1); });
          } catch (e) { throw new Error(`it is in both places now, as the old one could not be deleted: ${message(e)}`); }
          if (this.file === file) this.shut();
          if (!this.file && (this.space === ALL || this.space === to.space)) this.open(cx, made, made);
        }
        this.note = keep ? `Copied to ${where}. They are two separate notes now.` : `Moved to ${where}.`;
        if (this.file?.id !== made.id) this.done = { text: this.note, go: { id: made.id, space: to.space } };
      } catch (e) { this.error = `Not ${keep ? "copied" : "moved"}: ${message(e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  // Opens a note that went elsewhere.
  show(cx, { id, space }) {
    this.leave(cx, (cx) => {
      Object.assign(this, { kind: "notes", view: null, note: null, place: "all" });
      if (this.space !== ALL) this.space = space;
      const found = this.find(id);
      if (found) this.open(cx, found, found);
      this.visit(cx);
    });
  }

  // Export and import, see backup.js.
  openBackup(cx) {
    cx.spawn(async (cx) => {
      if (this.busy || !(await this.save(cx))) return;
      if (!this.backup) {
        const folder = InputState.new({ value: home(), placeholder: "A folder on this computer" }), file = InputState.new({ placeholder: "A file made by Export" });
        const at = this.backup = { folder, file, saved: null, found: null, done: null };
        folder.on("submit", (_e, cx) => this.exportAll(cx));
        file.on("submit", (_e, cx) => this.readBackup(cx));
        file.on("change", (_e, cx) => { at.found = at.done = null; cx.notify(); });
        const downloads = joined(home(), "Downloads");
        // Herdr gives null for what is not there, and an error for a folder.
        await DISK.read(downloads).catch(() => { if (folder.value() === home()) folder.set_value(downloads); });
      }
      Object.assign(this.backup, { saved: null, done: null });
      Object.assign(this, { view: "backup", error: null, note: null });
      cx.notify();
    });
  }

  // Runs one step of it, and says what went wrong.
  step(cx, busy, trouble, what) {
    if (this.busy) return;
    Object.assign(this, { busy, error: null, note: null });
    cx.notify();
    cx.spawn(async (cx) => {
      try { await what(cx); } catch (e) { this.error = `${trouble}: ${message(e)}`; }
      this.busy = null;
      cx.notify();
    });
  }

  // The system's own window. Linux may have none, as in WSL: then there is an error, or null at once.
  choose(cx, input, kind) {
    this.step(cx, "Choosing…", "Not chosen", async () => {
      const start = Date.now(), linux = window()?.platform === "linux", none = "there is no window to choose with here. Type or paste the path";
      let path = null;
      try { path = kind === "folder" ? await pickFolder({ prompt: "Export here" }) : (await pickFiles({ prompt: "Import" }))?.[0]; } catch (e) { throw linux ? new Error(none) : e; }
      if (!path && linux && Date.now() - start < 250) throw new Error(none);
      if (!path) return;
      input.set_value(path);
      if (kind === "file") await this.findBackup();
    });
  }

  exportAll(cx) {
    const { backup } = this;
    backup.saved = null;
    this.step(cx, "Exporting…", "Not exported", async () => {
      const items = {};
      for (const kind of KINDS) items[kind] = await load(DISK, this.path(kind));
      if (!KINDS.some((kind) => items[kind].some((x) => !x.deleted))) throw new Error("there are no Local notes or prompts yet");
      backup.saved = await store(DISK, typedPath(backup.folder.value(), home()), pack(items, spaces(), day(new Date())));
    });
  }

  readBackup(cx) { this.step(cx, "Reading…", "Not read", () => this.findBackup()); }

  async findBackup() {
    const { backup } = this;
    backup.found = backup.done = null;
    let path = typedPath(backup.file.value(), home());
    if (!path) throw new Error("choose a file first");
    // Herdr's files are in WSL then, and the window to choose with gives Windows paths.
    if (window()?.platform === "windows" && settings()?.wsl && /^([a-z]:[\\/]|\\\\)/i.test(path)) {
      const r = await exec("wslpath", ["-a", "-u", path], { timeout: 30000 });
      if (r.code === 0) path = r.stdout.replace(/\n$/, "");
    }
    const text = await DISK.read(path);
    if (text === null) throw new Error("there is no such file");
    const items = unpack(text), counts = {};
    // Tried on a copy.
    for (const kind of KINDS) counts[kind] = merge([...(await load(DISK, this.path(kind)))], items[kind], spaces());
    backup.found = { items, says: sums(counts, false), any: KINDS.some((kind) => counts[kind].added) };
  }

  importAll(cx) {
    const { backup } = this, { items } = backup.found;
    this.step(cx, "Importing…", "Not imported", async (cx) => {
      const counts = { notes: { added: 0, both: 0, same: 0, away: 0 }, prompts: { added: 0, both: 0, same: 0, away: 0 } };
      for (const kind of KINDS) {
        try { counts[kind] = await this.change(cx, kind, (all) => merge(all, items[kind], spaces())); }
        catch (e) { throw new Error(`${message(e)}.${counts.notes.added ? " The notes are in, the prompts are not." : ""}`); }
      }
      Object.assign(backup, { found: null, done: sums(counts, true) });
    });
  }

  // The small window for a text selected in a terminal.
  ask(cx, { kind, text, space }) {
    this.kind = kind;
    this.space = space ?? shownSpace();
    const name = titleOf({ name: "", text }).slice(0, 60), input = InputState.new({ value: name, placeholder: "Name" });
    this.asked = { kind, text, place: "computer", input, done: null };
    input.on("submit", (_e, cx) => this.keep(cx));
    input.set_selected_range({ start: 0, end: name.length });
    input.focus();
    this.visit(cx);
    this.reload(cx);
  }

  keep(cx) {
    const { asked } = this, name = asked.input.value().trim(), now = Date.now();
    if (this.busy || asked.done) return;
    this.error = name ? null : "Give it a name.";
    if (!name) return cx.notify();
    this.busy = "Saving…";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (asked.place === "project") await this.makeFile(cx, this.space, name, asked.text);
        else await this.change(cx, asked.kind, (items) => { items.push({ id: newId(), name, text: asked.text, created: now, changed: now, ...(asked.kind === "notes" ? { space: this.space, where: this.nameOf(this.space) } : {}) }); });
        asked.done = `Saved. It is in the Drawer, under ${asked.kind === "notes" ? "Notes" : "Prompts"}.`;
      } catch (e) { this.error = `Not saved: ${message(e)}`; }
      this.busy = null;
      cx.notify();
      if (!asked.done) return;
      await cx.sleep(1500);
      closeOverlay(props().overlay);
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
    if (this.asked) return this.renderAsked();
    const t = theme(), { file, docked, kind, narrow, size: { width } } = this;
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
    const list = kind === "notes" && !gone ? listed(this.notesOf(this.space, this.place), { query: this.query }) : listed(items ?? [], { query: this.query, space, deleted: gone });
    const many = (which) => (which === "notes" ? this.notesOf(this.space) : (this.items.prompts ?? []).filter((x) => !x.deleted)).length;
    const lost = (items ?? []).filter((x) => x.deleted && (space === null || x.space === space)).length;
    const choose = (id, cx) => { if (id === kind) { if (this.view === "backup") { this.view = null; cx.notify(); } } else this.leave(cx, () => { this.kind = id; this.view = null; this.error = this.note = null; }); };
    const all = targets(), target = targetOf(all, this.target);

    const tabs = h_flex().flex_none().gap(4).items_center().children([["notes", "Notes"], ["prompts", "Prompts"]].map(([id, label]) => hold(h_flex().id(`drawer-${id}`)).h(28).px(10).gap(6).items_center().rounded(7).cursor_pointer()
      .when(id === kind, (el) => el.bg(t.selected)).when(id !== kind, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => choose(id, cx)).child(label).child(div().text_size(11).text_color(t.dim).child(String(many(id)))))
      .concat(small("drawer-more", "more", "Export or import", (cx) => (this.view === "backup" ? (this.view = null, cx.notify()) : this.openBackup(cx)), this.view === "backup")));

    // Where a note is.
    const own = (x) => x.place === "project";
    const badge = (x) => h_flex().id(`badge-${x.id}`).h(17).px(5).gap(4).flex_none().items_center().rounded(5).bg(own(x) ? `${t.ansi4}1f` : t.hover).text_size(10.5).text_color(own(x) ? t.ansi4 : t.muted)
      .tooltip(own(x) ? `In the project${x.on ? ` on ${x.on}` : ""}: ${this.short(x)}` : "Only in Herdr, on this computer")
      .child(glyph(own(x) ? "project" : "computer", 11, own(x) ? t.ansi4 : t.muted)).child(own(x) ? "Project" : "Local");
    const places = (at, onPick) => this.places(at, onPick, hold);
    const line = (x) => row(`item-${x.id}`, file?.id === x.id, (cx) => { if (file?.id === x.id) { if (this.view === "backup") { this.view = null; cx.notify(); } } else this.leave(cx, (cx) => { const now = this.find(x.id); if (now) this.open(cx, now, now); }); })
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).truncate().child(titleOf({ ...x, name: named(x) }))).when(Boolean(x.pinned), (el) => el.child(glyph("pin", 12, t.accent))).child(div().flex_none().text_size(11).text_color(t.dim).child(when(x.changed ?? 0))))
        .child(h_flex().gap(6).items_center().when(kind === "notes", (el) => el.child(badge(x)))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child((kind === "notes" && this.space === ALL ? [this.nameOf(x.space), aboutOf({ ...x, name: named(x) })].filter(Boolean).join("  ·  ") : aboutOf({ ...x, name: named(x) }) || " ")))));
    const goneLine = (x) => h_flex().id(`gone-${x.id}`).flex_none().px(8).py(6).gap(8).items_center()
      .child(v_flex().flex_1().min_w(0).child(div().truncate().child(titleOf(x))).child(div().truncate().text_size(12).text_color(t.muted).child(`Deleted ${when(x.deleted)}${x.from ? ", was in the project" : ""}`)))
      .child(button(`restore-${x.id}`, "Restore", true, false, (cx) => this.act(cx, (all) => { edit(all, x.id, { deleted: null }); }, () => { if (lost === 1) this.view = null; if (x.from) this.note = "It is a Local note now. Move to Project takes it back."; })));

    const empty = this.query ? "Nothing found." : gone ? "Nothing here." : kind === "notes" ? (this.place === "project" ? "No notes in this project. To put one there, choose Project when you make it: its folder .notes is made then, and agents can read it." : `No notes ${this.space === ALL ? "" : "in this space "}yet. New makes one. Everything is saved while you type.`)
      : "Keep the prompts you use again and again here. New makes one. {{file}} in a prompt is a field: you are asked for it each time.";
    const troubles = () => {
      const some = (this.space === ALL ? [...this.projects.entries()] : [[this.space, this.projects.get(this.space)]]).filter(([, p]) => p);
      if (kind === "notes" && some.some(([, p]) => !p.items && !p.error)) return [this.space === ALL ? "Looking in the projects…" : "Looking in the project…"];
      return some.flatMap(([id, p]) => [...(p.error ? [`The project of ${this.nameOf(id)} can't be read: ${p.error}`] : []), ...(p.big ? [`${p.big} longer than 90 KB in the project of ${this.nameOf(id)}, not shown.`] : [])]);
    };
    const listPane = (full) => v_flex().flex_none().gap(8).p(full ? 0 : 8).when(full, (el) => el.w_full().h_full()).when(!full, (el) => el.w(SIDE).h_full().border_r_1().border_color(t.border))
      .when(kind === "notes" && !gone, (el) => el.child(hold(h_flex().id("drawer-space")).h(30).px(9).gap(6).flex_none().items_center().rounded(8).border_1().border_color(t.input).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip("Whose notes to show").on_click((_e, cx) => this.leave(cx, () => { this.view = "spaces"; }))
        .child(div().flex_1().min_w(0).truncate().child(this.space === ALL ? "All spaces" : `Space: ${this.nameOf(this.space)}`)).child(glyph("chevron", 13))))
      .when(!gone, (el) => el.child(h_flex().flex_none().gap(6).items_center().child(hold(div().id("drawer-search")).flex_1().min_w(0).child(field(this.search).h(30)))
        .child(hold(h_flex().id("drawer-new")).h(30).px(10).gap(5).flex_none().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).cursor_pointer().hover((s) => s.opacity(0.88))
          .on_click((_e, cx) => this.add(cx)).child(glyph("plus", 14, t.solid_foreground)).child("New"))))
      .when(gone, (el) => el.child(h_flex().flex_none().gap(6).items_center().child(small("gone-back", "back", "Back", (cx) => { this.view = null; cx.notify(); })).child(div().flex_1().min_w(0).truncate().child("Deleted"))
        .when(list.length > 0, (el) => el.child(button("gone-empty", "Delete for good", true, false, (cx) => this.act(cx, (all) => { for (const x of listed(all, { query: this.query, space, deleted: true })) all.splice(all.indexOf(x), 1); }, () => { this.view = null; }))))))
      .when(kind === "notes" && !gone, (el) => el.child(h_flex().flex_none().gap(4).items_center().children([["all", "All"], ["computer", "Local"], ["project", "Project"]].map(([id, label]) => hold(h_flex().id(`place-${id}`)).h(24).px(8).gap(5).items_center().rounded(6).cursor_pointer().text_size(12)
        .when(id === this.place, (el) => el.bg(t.selected)).when(id !== this.place, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
        .tooltip({ all: "Notes in both places", computer: "In Herdr on this computer", project: "In the folder .notes of the project, where agents can read them" }[id])
        .on_click((_e, cx) => { this.place = id; cx.notify(); }).children(id === "all" ? [] : [glyph(id, 12)]).child(label)))))
      .child(scroll("drawer-list").children(list.slice(0, 300).map(gone ? goneLine : line))
        .when(items !== null && !list.length, (el) => el.child(div().p(8).child(quiet(empty))))
        .when(kind === "notes" && !gone && this.place !== "computer", (el) => el.children(troubles().map((text) => div().px(8).py(4).text_size(12).text_color(t.ansi3).child(text)))))
      .when(!gone && lost > 0, (el) => el.child(hold(h_flex().id("drawer-deleted")).h(26).px(8).gap(6).flex_none().items_center().rounded(7).cursor_pointer().text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.leave(cx, () => { this.view = "deleted"; })).child(glyph("trash", 13)).child(`Deleted (${lost})`)));

    // Open spaces, then closed ones that still have notes.
    const spacesPane = () => {
      const open = spaces(), notes = (this.items.notes ?? []).filter((x) => !x.deleted), all = this.notesOf(ALL), closed = [...new Set(notes.map((x) => x.space))].filter((id) => !open.some((s) => s.id === id));
      const one = (id, name, count) => row(`space-${id}`, id === this.space, (cx) => { this.space = id; this.view = null; this.visit(cx); cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().child(name)).child(quiet(String(count)));
      return v_flex().size_full().gap(6).child(h_flex().flex_none().gap(6).items_center().child(small("spaces-back", "back", "Back", (cx) => { this.view = null; cx.notify(); })).child("Whose notes to show"))
        .child(scroll("drawer-spaces").child(one(ALL, "All spaces", open.every((s) => this.projects.get(s.id)?.items) ? all.length : "")).children(open.map((s) => one(s.id, s.machine ? `${s.name}  ·  ${s.machine}` : s.name, this.notesOf(s.id).length || (this.projects.get(s.id)?.items ? 0 : ""))))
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

    const link = (id, label, tip, onClick) => hold(div().id(id)).flex_none().text_color(t.accent).tooltip(tip).when(idle, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx))).when(!idle, (el) => el.opacity(0.45)).child(label);
    const filePane = () => {
      const { item } = file, saved = file.dirty ? (file.failed ? "Not saved" : "Saving…") : file.isNew ? "" : `Saved ${when(file.item.changed ?? 0)}`;
      return v_flex().size_full().gap(8)
        .child(h_flex().flex_none().gap(4).items_center()
          .when(narrow, (el) => el.child(small("item-back", "back", "Back to the list", (cx) => this.back(cx))))
          .child(hold(div().id("item-name")).flex_1().min_w(0).child(field(file.name).h(30)))
          .when(!file.isNew, (el) => el
            .when(!own(item), (el) => el.child(small("item-pin", "pin", file.item.pinned ? "Don't keep it at the top" : "Keep it at the top", (cx) => this.act(cx, (all) => { edit(all, file.id, { pinned: file.item.pinned ? null : true }); }), Boolean(file.item.pinned))))
            .child(small("item-twice", "twice", "Duplicate", (cx) => this.duplicate(cx))))
          .child(small("item-delete", "trash", "Delete", (cx) => this.remove(cx))))
        .when(kind === "notes", (el) => el.child(h_flex().flex_none().gap(8).items_center().text_size(12)
          .children(file.isNew ? [places(own(item) ? "project" : "computer", (id) => { file.item = { ...item, place: id }; })]
            : [badge(item), div().flex_1().min_w(0).truncate().text_color(t.dim).child(narrow ? "" : own(item) ? this.short(item) : "Only in Herdr, on this computer"),
              ...(spaces().some((s) => s.id === item.space) ? [link("item-move", own(item) ? "Move to Local" : "Move to Project", own(item) ? "Off the project, into Herdr on this computer" : "Into the folder .notes of this project, where agents can read and change it", (cx) => this.carry(cx, { place: own(item) ? "computer" : "project", space: item.space }, false))] : []),
              link("item-carry", "Copy, or another space…", "Choose where it should go", (cx) => this.plan(cx))])))
        .child(hold(div().id("item-body")).flex_1().min_h(0).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_hidden().child(Editor.new(file.editor).size_full().text_color(t.foreground)))
        .child(h_flex().flex_none().gap(8).items_center().child(div().flex_none().text_size(12).text_color(file.failed ? t.ansi1 : t.dim).child(saved || " ")).child(div().flex_1())
          .when(file.failed, (el) => el.child(hold(div().id("item-discard")).flex_none().text_size(12).text_color(t.accent).cursor_pointer().on_click((_e, cx) => { this.shut(); this.error = null; cx.notify(); }).child("Discard my changes"))))
        .child((narrow ? v_flex() : h_flex()).flex_none().gap(8)
          .child(hold(h_flex().id("item-target")).h(30).px(9).gap(7).min_w(0).when(!narrow, (el) => el.flex_1()).items_center().rounded(8).border_1().border_color(t.input).cursor_pointer().hover((s) => s.bg(t.hover))
            .tooltip("Where Insert and Send put it").on_click((_e, cx) => { this.view = "target"; cx.notify(); })
            .children(target ? [face(target, 15)] : []).child(div().flex_1().min_w(0).truncate().child(target ? `${target.name}  ·  ${target.spaceName}` : "No terminal")).child(glyph("chevron", 13)))
          .child(h_flex().flex_none().gap(8).justify_end()
            .child(button("item-copy", "Copy", idle, false, (cx) => this.use(cx, "copy")))
            .child(button("item-insert", "Insert", idle && Boolean(target), !target?.agent, (cx) => this.use(cx, "insert"), "Put it at the cursor, without Enter"))
            .child(button("item-send", "Send", idle && Boolean(target?.agent), Boolean(target?.agent), (cx) => this.use(cx, "send"), target && !target.agent ? "Only to an AI agent: a terminal would run it as commands" : "Put it in and press Enter"))));
    };

    const carryPane = () => {
      const { item } = file, { trip } = this, open = spaces(), find = trip.query.value().trim().toLowerCase(), label = (s) => (s.machine ? `${s.name}  ·  ${s.machine}` : s.name);
      const at = own(item) ? "project" : "computer", to = open.find((s) => s.id === trip.space), same = trip.place === at && trip.space === item.space, root = this.projects.get(trip.space);
      // Its own space first, the others as in the sidebar.
      const some = [...open].sort((a, b) => (b.id === item.space) - (a.id === item.space)).filter((s) => !find || label(s).toLowerCase().includes(find));
      const pick = (id, options, now, set) => h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.hover).children(options.map(([value, text, icon]) => hold(h_flex().id(`${id}-${value}`)).h(26).px(12).gap(6).items_center().rounded(6)
        .when(value === now, (el) => el.bg(t.popover).border_1().border_color(t.input)).when(value !== now, (el) => el.text_color(t.muted).cursor_pointer().on_click((_e, cx) => { set(value); cx.notify(); }))
        .children(icon ? [glyph(icon, 13, value === now ? t.foreground : t.muted)] : []).child(text)));
      const step = (text, el) => h_flex().flex_none().gap(10).items_center().child(div().w(narrow ? 44 : 56).flex_none().text_size(12).text_color(t.muted).child(text)).child(el);
      const says = same ? "It is there already. Choose another space or place."
        : trip.place === "computer" ? `Only in Herdr on this computer, with the notes of ${to?.name ?? ""}.`
          : root?.error ? `That project can't be read: ${root.error}`
            : `A file in ${root?.root ? this.short({ root: root.root, name: "", space: trip.space }).replace(/[\\/][^\\/]*$/, "") : `.notes of ${to?.name ?? "the project"}`}. Agents there can read and change it.`;
      const go = idle && !same && Boolean(to);
      return v_flex().size_full().gap(10)
        .child(h_flex().flex_none().gap(6).items_center().child(small("carry-back", "back", "Back to the note", (cx) => { this.view = null; cx.notify(); }))
          .child(div().flex_1().min_w(0).truncate().font_semibold().child(titleOf({ ...item, name: named(item) }))).child(badge(item)))
        .child(step("Do", pick("trip-do", [["move", "Move"], ["copy", "Copy"]], trip.keep ? "copy" : "move", (x) => { trip.keep = x === "copy"; })))
        .child(step("To", pick("trip-to", [["computer", "Local", "computer"], ["project", "Project", "project"]], trip.place, (x) => { trip.place = x; })))
        .child(h_flex().flex_1().min_h(0).gap(10).items_start().child(div().w(narrow ? 44 : 56).pt(7).flex_none().text_size(12).text_color(t.muted).child("Space"))
          .child(v_flex().flex_1().min_w(0).h_full().rounded(8).border_1().border_color(t.border).p(4).gap(4)
            .when(open.length > 7, (el) => el.child(hold(div().id("trip-search")).flex_none().child(field(trip.query).h(28))))
            .child(scroll("drawer-carry").children(some.map((s) => row(`trip-${s.id}`, s.id === trip.space, (cx) => { trip.space = s.id; cx.spawn((cx) => this.lookAt(cx, s.id)); cx.notify(); })
              .child(div().flex_1().min_w(0).truncate().child(label(s))).children(s.id === item.space ? [quiet("now here")] : [])))
              .when(!some.length, (el) => el.child(div().p(8).child(quiet("Nothing found.")))))))
        .child(h_flex().flex_none().gap(10).items_center().child(div().flex_1().min_w(0).text_size(12).text_color(same ? t.dim : t.muted).child(says))
          .child(button("trip-go", trip.keep ? "Copy" : "Move", go, true, (cx) => this.carry(cx, { place: trip.place, space: trip.space }, trip.keep))));
    };

    const backupPane = () => {
      const { backup } = this, { saved, found, done } = backup, tell = (lines, color = t.muted) => v_flex().flex_none().gap(3).text_size(12).text_color(color).children(lines.map((x) => div().child(x)));
      const line = (id, input, kind, name, primary, go) => (narrow ? v_flex() : h_flex()).flex_none().gap(8).child(hold(div().id(`${id}-path`)).when(!narrow, (el) => el.flex_1()).min_w(0).child(field(input).h(30)))
        .child(h_flex().flex_none().gap(8).justify_end().child(button(`${id}-choose`, "Choose…", idle, false, (cx) => this.choose(cx, input, kind))).child(button(`${id}-go`, name, idle, primary, go)));
      return scroll("drawer-backup").gap(10).size_full()
        .child(h_flex().flex_none().gap(6).items_center().child(small("backup-back", "back", "Back", (cx) => { this.view = null; cx.notify(); })).child(div().flex_1().min_w(0).truncate().font_semibold().child("Export and import")))
        .child(v_flex().flex_none().gap(8).p(12).rounded(9).border_1().border_color(t.border).child(div().font_semibold().child("Export"))
          .child(quiet("Saves your Local notes and all prompts in a file, as plain text. Project notes stay in their projects."))
          .child(line("export", backup.folder, "folder", "Export", true, (cx) => this.exportAll(cx)))
          .when(Boolean(saved), (el) => el.child(tell(saved.map((x) => `Saved: ${x}`), t.ansi2))))
        .child(v_flex().flex_none().gap(8).p(12).rounded(9).border_1().border_color(t.border).child(div().font_semibold().child("Import"))
          .child(quiet("Adds what is in such a file. Nothing you have is changed or deleted."))
          .child(line("import", backup.file, "file", "Read", !found, (cx) => this.readBackup(cx)))
          .when(Boolean(found), (el) => el.child(tell(found.says, t.foreground)).when(found.any, (el) => el.child(h_flex().justify_end().child(button("import-all", "Import", idle, true, (cx) => this.importAll(cx))))))
          .when(Boolean(done), (el) => el.child(tell(done, t.ansi2))));
    };

    const inside = this.view === "backup" ? backupPane : this.view === "carry" && file ? carryPane : this.view === "spaces" ? spacesPane : this.view === "target" ? targetPane : this.view === "fill" ? fillPane : null;
    const hint = () => div().size_full().flex().items_center().justify_center().p(20).child(quiet(kind === "notes" ? "Choose a note, or make a new one." : "Choose a prompt, or make a new one."));
    const body = narrow ? div().flex_1().min_h(0).child(inside ? inside() : file ? filePane() : listPane(true))
      : h_flex().flex_1().min_h(0).rounded(9).border_1().border_color(t.border).overflow_hidden()
        .child(this.view === "spaces" ? v_flex().flex_none().w(SIDE).h_full().p(8).border_r_1().border_color(t.border).child(spacesPane()) : listPane(false))
        .child(div().flex_1().min_w(0).h_full().p(10).child(inside && this.view !== "spaces" ? inside() : file ? filePane() : hint()));
    const says = this.error ?? this.busy ?? this.note;
    const told = () => div().flex_none().text_size(12).text_color(this.error ? t.ansi1 : this.busy ? t.dim : t.ansi2).child(says ?? " ");
    // What went to another space is one click away.
    const after = !this.error && !this.busy && this.done && this.done.text === this.note ? [link("done-show", "Show it", "Open it where it is now", (cx) => this.show(cx, this.done.go))] : [];
    const shutWindow = (cx) => (docked ? this.leaveHidden(cx) : this.quit(cx));
    const frame = (el) => (docked ? measured(el, this) : resizable(el, this, SIZE));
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
      .child(narrow ? tabs : h_flex().flex_none().gap(12).items_center().child(tabs).child(told().flex_1().min_w(0).truncate().text_right()).children(after))
      .child(body)
      .when(narrow && Boolean(says), (el) => el.child(h_flex().flex_none().gap(8).items_center().child(told().flex_1().min_w(0)).children(after)));
  }

  // The path of a note in a project, from the home folder where it is in there.
  short(item) {
    const path = pathOf(item.root, item.name), home = this.projects.get(item.space)?.home;
    return home && path.startsWith(home) && /^[\\/]/.test(path.slice(home.length)) ? `~${path.slice(home.length)}` : path;
  }

  // Chooses where a new note goes.
  places(at, onPick, hold) {
    const t = theme(), error = this.projects.get(this.space === ALL ? shownSpace() : this.space)?.error;
    return h_flex().flex_none().gap(4).items_center().text_size(12).child(div().text_color(t.muted).child("Keep it in")).children([["computer", "Local"], ["project", "Project"]].map(([id, label]) => {
      const no = id === "project" && Boolean(error);
      return hold(h_flex().id(`keep-${id}`)).h(24).px(8).gap(5).items_center().rounded(6).tooltip(no ? error : id === "project" ? "A file in its folder .notes, where agents can read and change it too" : "Only in Herdr, on this computer")
        .when(id === at, (el) => el.bg(t.selected)).when(id !== at, (el) => el.text_color(t.muted)).when(no, (el) => el.opacity(0.45))
        .when(!no && id !== at, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { onPick(id); cx.notify(); }))
        .child(svg(`mods/${MOD}/${id}.svg`).size(12).flex_none().text_color(t.muted)).child(label);
    }));
  }

  renderAsked() {
    const t = theme(), { asked } = this, fixed = sizeOf(this, ASK_SIZE).height !== null, idle = !this.busy && !asked.done;
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation()), shut = () => closeOverlay(props().overlay), notes = asked.kind === "notes";
    const button = (id, label, primary, onClick) => hold(h_flex().id(id)).h(30).px(14).flex_none().items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .when(idle, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx))).when(!idle, (el) => el.opacity(0.45)).child(label);
    const says = this.error ?? this.busy ?? asked.done, lines = asked.text.split("\n");
    return resizable(v_flex().id("drawer-ask"), this, ASK_SIZE).track_focus(this.handle).p(16).gap(10).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); shut(); } })
      .child(h_flex().gap(8).items_baseline().child(div().flex_none().text_size(15).font_semibold().child(notes ? "Save as note" : "Save as prompt"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(notes ? `Space: ${this.nameOf(this.space)}` : "For all spaces")))
      .child(hold(div().id("ask-name")).child(Input.new(asked.input).h(34).px(10).rounded(8).border_1().border_color(t.accent).bg(t.background).text_color(t.foreground)))
      .when(notes, (el) => el.child(this.places(asked.place, (id) => { asked.place = id; }, hold)))
      .child(hold(v_flex().id("ask-text")).when(fixed, (el) => el.flex_1().min_h(0)).when(!fixed, (el) => el.h(Math.min(150, 20 + 19 * lines.length)).flex_none()).px(10).py(8).rounded(8).border_1().border_color(t.border).overflow_y_scrollbar().font_family("Geist Mono").text_size(11.5).text_color(t.muted)
        .children(lines.slice(0, 200).map((l) => div().flex_none().child(l || " "))))
      .child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).text_size(12).text_color(this.error ? t.ansi1 : asked.done ? t.ansi2 : t.dim).child(says ?? " "))
        .child(button("ask-cancel", "Cancel", false, shut)).child(button("ask-save", "Save", true, (cx) => this.keep(cx))));
  }

  // In the panel the open item stays, and is saved.
  leaveHidden(cx) { cx.spawn((cx) => this.save(cx)); hidePanel(); }
}
