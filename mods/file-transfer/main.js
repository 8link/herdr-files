// Sends files to, and downloads files from, the machine a terminal runs on.
// For a terminal on this computer it shows this computer's files, with nothing to transfer.
// Props (all optional): { terminal: "machine/t7", action: "send", folder: "/srv", preview: "src/a.js:12", view: "/srv/a.png" }.
// With `preview` or `download`, text that names a file, it only does that with the file, in a small window.
// With `view`, a full path, it is a window that shows this file.
// Without a terminal it uses the focused one. `selected`: names to select in the folder.
// `machine`: another one than the terminal's, "" for this computer.
// With `docked` it is the copy in Herdr's right panel, which shows the folder of the space that is on.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, EditorState } from "gpui-base";
import { exec, hc, panes, spaces, terminals, focused, pickFiles, pickFolder, props, closeOverlay, openOverlay, theme, window, settings, home, appHome, shared, setShared, notify, checking } from "herdr";
import { findMachine, machines, listFolder, whatExists, carry, lies, cancel, abandon, sweep, allowReplacing, freePaths, baseName, joinPath, badLocalName, guestPaths, onWindowsDisk, rename, remove, countIn, makeFolder, opensAsIs, looksLikeText, previewName, previewFolder, openPreview, openPreviews, dropPreview, addressPath, nameStart, parentOf, pathsIn, firstPath, projectFolder, copyHere, unquoted, whatIs, suggest, sortEntries, sizeText, dateText, LIST_LIMIT } from "./transfer.js";
import { language, look, fileType } from "./view.js";
import { newPast, moved, target, stepped } from "./past.js";
import { renderViewer } from "./viewer.js";
import { inPanel, stayInPanel, passedOn, keepWindow, gone, hidePanel, measured, sizeOf, resizable, ROOM, NARROW, BARE, dockButton, headButton, move, SIDE, closeButton, refreshButton, titleBar, patience } from "./dock.js";
import { newImageFolder, dropImageFolder, sweepImages } from "./images.js";

const message = (e) => String(e?.message ?? e);
const LAST_FOLDER = "file-transfer.folder", SORT = "file-transfer.sort";
// The columns of a list, with the width of all but the first, and that where there is little room.
const COLUMNS = [["name", "Name"], ["size", "Size", 72, 56], ["modified", "Date", 118, 42]];
// Like ls: the day, or the year if it was another one.
const shortDate = (date) => (date.startsWith(`${new Date().getFullYear()}-`) ? date.slice(5, 10) : date.slice(0, 4));
const SIZE = "file-transfer.size", VIEW_SIZE = "file-transfer.view-size", START_SIZE = { width: 760, height: 640 }, LEAST = { width: 460, height: 400 };
// With two lists. dock.js knows the first two as well.
const TWO = { key: "file-transfer.size-two", start: { width: 1120, height: 680 }, least: { width: 720, height: 420 } };
// The small window of Preview and Download is always as high as what is in it.
const QUICK = { key: "file-transfer.quick-size", start: { width: 420, height: null }, least: { width: 320 } };
const MONO = "Geist Mono";
const MENU_WIDTH = 190, MENU_ROW = 30, SUGGESTIONS = 8;
// Where the address bar ends, from the top of the window.
const ADDRESS_END = 92, ADDRESS_END_TWO = 126;
// Between the two lists.
const GAP = 12;
// How a list is sorted: the second one has an order of its own.
const sortKey = (second) => (second ? `${SORT}-side` : SORT);
const sorting = (second) => {
  const saved = shared(sortKey(second));
  return { by: COLUMNS.some(([by]) => by === saved?.by) ? saved.by : "name", descending: saved?.descending === true };
};
const shorten = (names) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`;
const placeName = (on) => on ?? "this computer";
const plural = (n) => `${n} item${n === 1 ? "" : "s"}`;

export default class FileTransfer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.docked = inPanel();
    this.room = ROOM;         // the size of the panel, when docked
    this.sizing = null;       // while an edge is dragged, see resizable() in dock.js
    this.reset();
    if (checking()) return;
    this.calm = patience(cx);
    // Tab moves the keyboard to the next field unless something further in has its own use for it.
    cx.bind_keys([{ keystroke: "tab", action: "file_transfer_complete", context: "FileTransferAddress" }]);
    cx.spawn(async () => { await sweepImages(); });
    if (this.docked) return stayInPanel("file-transfer", this, cx);
    if (this.moved = passedOn("file-transfer", cx)) return;
    keepWindow("file-transfer", this, cx);
    this.handle.focus();
    this.begin(cx, props() ?? {});
  }

  reset() {
    // What is listed is a pane: this window itself, which starts where the terminal is, `side` beside it, or `local`.
    // Each has on (a machine's name, null for this computer), windows, folder, past and selected.
    this.folder = null;       // { path, entries, limited }
    this.past = newPast();    // the folders before this one
    this.selected = new Set();
    this.job = null;          // the running transfer
    this.rows = [];           // its files, kept on screen afterwards
    this.question = null;     // { text, input, options, answer } while asking something
    this.menu = null;         // { pane, entry, x, y, at } while a right-click menu shows, or with items of its own: { items, width, x, y, at }
    this.address = null;      // { pane, input, items, more, at, last } while the address is edited
    this.busy = "Connecting…";
    this.error = null;
    this.local = null;        // our own picker for this computer, while it shows
    this.side = null;         // the other list, while two show
    this.first = false;       // whether this one is on the left then
    this.machines = null;     // [{ name, address }], for choosing one
    this.drag = null;         // { pane, entry, right, names, from, on, x, y, height, over } from a press on an entry, `on` once it is dragged, `right` with that button
    this.drop = false;        // whether that press ended as a drag, so it is no click
    this.note = null;         // where the last files went
    this.quick = null;        // { name, missing, from } while only previewing or downloading what was selected
    this.viewing = null;      // { path, name, … } while this window shows a file, see `show`
    this.clicked = null;      // the entry last clicked, to know a double-click on it
  }

  // Whether it may show something else now.
  get free() { return !this.busy && !this.job && !this.question && !this.local && !this.address && !this.menu; }

  // Why it can't be docked now, or taken out of the panel: the other copy starts anew.
  get wait() { return this.job ? "Wait until copying is done" : this.busy || this.question || this.local ? "Finish this first" : null; }

  // What the other copy needs to show the same.
  about() { return { terminal: this.terminal, machine: this.terminal ? this.on ?? "" : undefined, folder: this.folder?.path, selected: [...this.selected] }; }

  // Starts, or starts over with something else to show: see the props above.
  begin(cx, about) {
    this.reset();
    cx.notify();
    // `shown`: another terminal shown in the focused pane for now.
    const f = focused(), terminal = about.terminal ?? f?.shown ?? f?.terminal;
    this.terminal = terminal;
    const slash = terminal?.indexOf("/") ?? -1;
    const home = slash > 0 ? terminal.slice(0, slash) : null;
    this.on = (about.machine ?? null) === null ? home : about.machine || null;
    // What Home opens, and where: for the machine of the terminal its workspace.
    this.rootOn = home;
    if (about.view) return this.show(about.view, cx);
    // Home: where the space's first terminal is now, the folder Herdr names the space after. The
    // folder a space has on record is only where the terminal focused when it was made was, often
    // another project. Empty is the machine's home folder, which is also where relative paths start.
    const tab = panes().find((p) => p.terminal === terminal)?.tab ?? f?.tab;
    const space = spaces().find((s) => s.tabs.some((x) => x.id === tab));
    const machineOf = (address) => (address?.includes("/") ? address.slice(0, address.indexOf("/")) : null);
    const first = space?.tabs.flatMap((x) => panes().filter((p) => p.tab === x.id)).find((p) => p.cwd && p.terminal && machineOf(p.terminal) === home);
    this.root = first?.cwd ?? (space && (space.machine ?? null) === home ? space.folder : "").replace(/^~(?=[\\/]|$)[\\/]*/, "");
    if (first) cx.spawn(async (cx) => {
      this.root = await projectFolder(this.host(cx), home, first.cwd);
      cx.notify();
    });
    const start = about.folder ?? panes().find((p) => p.terminal === terminal)?.cwd ?? terminals().find((t) => t.address === terminal)?.cwd ?? null;
    if (terminal && (about.preview || about.download)) return this.useSelected(about.preview ?? about.download, Boolean(about.download), start, cx);
    cx.spawn(async (cx) => { await sweep(this.host(cx)).catch(() => {}); });
    cx.spawn(async (cx) => { this.machines = await machines(this.host(cx)).catch(() => null); cx.notify(); });
    if (props()?.main && shared(SIDE)?.open) this.openSide(cx);
    cx.spawn(async (cx) => {
      let moved = false;
      try {
        if (!terminal) throw new Error("Focus a terminal first, then open this again.");
        try {
          if (!start) throw new Error("Herdr does not know it");
          this.folder = await listFolder(this.host(cx), this.on, start);
          for (const name of about.selected ?? []) if (this.folder.entries.some((e) => e.name === name)) this.selected.add(name);
        }
        catch (e) {
          // Say so, and don't go on to send: this isn't the folder they meant.
          moved = true;
          this.error = `Cannot open ${start ?? "the terminal's folder"} (${message(e)}). This is the home folder.`;
          this.folder = await listFolder(this.host(cx), this.on, null);
        }
      } catch (e) { this.error = message(e); }
      this.remember();
      this.busy = null;
      cx.notify();
      if (this.on && this.folder && !moved && about.action === "send") this.pickAndSend(cx);
    });
  }

  // A `cx` is only good inside the task it was given to, so this is made per task.
  host(cx) {
    // With `wsl` set in the Windows app, exec and hc run in that distribution: then
    // "this computer" is Linux, though the window and its dialogs are Windows'.
    const wsl = settings()?.wsl || null;
    return { exec: this.calm(exec), hc, sleep: (ms) => cx.sleep(ms), wsl, windows: window()?.platform === "windows" && !wsl };
  }

  // Whether the files shown have Windows' paths.
  get windows() { return !this.on && window()?.platform === "windows" && !settings()?.wsl; }

  // A path in the shown folder.
  path(name, pane = this) { return joinPath(pane.folder.path, name, pane.windows); }

  // Another pane, for a machine or this computer.
  pane(on) {
    return { on, folder: null, past: newPast(), selected: new Set(), get windows() { return !this.on && window()?.platform === "windows" && !settings()?.wsl; } };
  }

  // The two lists, from left to right.
  get both() { return this.first ? [this, this.side] : [this.side, this]; }

  // Shows the other list, as the two were left. The one that had the terminal's machine is where the terminal is now.
  openSide(cx) {
    const saved = shared(SIDE) ?? {}, left = saved.left ?? { on: null, folder: saved.folder }, right = saved.right ?? { on: this.on };
    const mine = saved.first === true;
    const has = (pane) => (pane.on ?? null) === this.on;
    this.first = has(left) === has(right) ? mine : has(left);
    const { on, folder } = this.first ? right : left;
    const side = this.side = this.pane(on ?? null);
    // Kept for the next time, also if the machine is away now.
    side.wanted = folder;
    side.busy = true;
    cx.notify();
    // The machine may be away. All else works meanwhile.
    cx.spawn(async (cx) => {
      const host = this.host(cx);
      try {
        const found = await (folder ? listFolder(host, side.on, folder).catch(() => listFolder(host, side.on, null)) : listFolder(host, side.on, null));
        side.folder ??= found;
        this.remember();
      } catch (e) { if (this.side === side) this.error ??= `${placeName(side.on)}: ${message(e)}`; }
      side.busy = false;
      cx.notify();
    });
  }

  // Keeps what the two lists show, and on which side.
  remember() {
    if (!this.side || !props()?.main) return;
    const [left, right] = this.both.map((pane) => ({ on: pane.on, folder: pane.folder?.path ?? pane.wanted ?? null }));
    setShared(SIDE, { open: true, left, right, first: this.first });
  }

  // Shows a second list, or no longer. The panel has no room for both, so from there it becomes a window.
  toggleSide(cx) {
    if (this.wait) return;
    this.closeAddress();
    this.menu = null;
    setShared(SIDE, { ...shared(SIDE), open: this.docked || !this.side });
    if (this.docked) return move("file-transfer", this.about());
    if (this.side) this.side = null;
    else this.openSide(cx);
    this.settle(cx, true);
    cx.notify();
  }

  // Shows another machine in a pane, or this computer. If it can't be reached, all stays as it was.
  switchTo(on, cx, pane) {
    if (pane.on === on && pane.folder) return;
    this.rows = [];
    this.task(cx, `Opening ${placeName(on)}…`, async (cx) => {
      const folder = await listFolder(this.host(cx), on, null);
      Object.assign(pane, { on, folder, past: newPast(), selected: new Set() });
      this.remember();
    });
  }

  // The list to choose a machine from, below the button at x, y.
  chooseMachine(cx, pane, x, y, width) {
    this.closeAddress();
    const item = (on, label, detail) => [`machine-${on ?? ""}`, label, (cx) => this.switchTo(on, cx, pane), detail, pane.on === on];
    const list = () => [item(null, "This computer", ""), ...(this.machines ?? []).map((m) => item(m.name, m.name, m.address))];
    const menu = this.menu = { pane, items: list(), x, y, width, at: -1 };
    cx.notify();
    // One may have been added meanwhile.
    cx.spawn(async (cx) => {
      this.machines = await machines(this.host(cx)).catch(() => this.machines);
      menu.items = list();
      cx.notify();
    });
  }

  // Lists a folder in a pane.
  async list(path, cx, pane = this) {
    const folder = await listFolder(this.host(cx), pane.on, path);
    pane.folder = folder;
    if (pane !== this.local) this.remember();
  }

  // Runs one thing at a time; errors land on screen.
  task(cx, busy, work) {
    if (this.busy || this.job || this.question) return;
    this.busy = busy;
    this.error = null;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await work(cx); }
      catch (e) { this.error = message(e); }
      this.busy = null;
      cx.notify();
    });
  }

  // Our own picker has its own waiting.
  load(cx, pane, work) {
    if (pane === this.local) this.loadLocal(cx, work);
    else this.task(cx, "Opening…", work);
  }

  open(path, cx, pane = this) {
    this.closeAddress();
    this.load(cx, pane, async (cx) => {
      const from = pane.folder?.path;
      await this.list(path, cx, pane);
      pane.selected.clear();
      moved(pane.past, from, pane.folder.path);
    });
  }

  // The side buttons of a mouse: "back" or "forward".
  step(way, cx, pane = this.local ?? this) {
    const { past, folder } = pane;
    if (!folder || this.viewing) return;
    const path = target(past, way, parentOf(folder.path, pane.windows));
    if (this.menu) { this.menu = null; cx.notify(); }
    if (path === null) return;
    this.closeAddress();
    this.load(cx, pane, async (cx) => {
      try { await this.list(path, cx, pane); }
      catch (e) { stepped(past, way, folder.path, null); throw e; }
      stepped(past, way, folder.path, pane.folder.path);
      pane.selected.clear();
    });
  }

  editAddress(cx, pane = this.local ?? this) {
    const { folder } = pane;
    if (this.address || !folder || (this.local ? this.local.loading : this.busy || this.job || this.question)) return;
    const input = InputState.new({ value: folder.path });
    this.menu = null;
    this.address = { pane, input, items: [], more: 0, at: -1, last: folder.path };
    input.on("change", (_e, cx) => this.suggest(cx));
    input.on("submit", (_e, cx) => {
      const a = this.address;
      if (a?.input === input) this.goTo(a.items[a.at]?.path ?? input.value(), cx);
    });
    // All of it, so that pasting replaces it.
    input.set_selected_range({ start: 0, end: folder.path.length });
    input.focus();
    cx.notify();
  }

  closeAddress() {
    if (!this.address) return;
    this.address = null;
    this.handle.focus();
  }

  // Lists what the typed address may go on with.
  suggest(cx) {
    const a = this.address, typed = a?.input.value();
    if (!a || typed === a.last) return;
    a.last = typed;
    a.at = -1;
    const { on, windows } = a.pane, folder = a.pane.folder.path;
    // While a name is being typed, a space at the end belongs to it.
    const text = /^\s*['"]/.test(typed) ? unquoted(typed) : typed.trimStart(), cut = nameStart(text, windows);
    const now = () => this.address === a && a.last === typed;
    const show = (found, cx) => {
      a.items = found.slice(0, SUGGESTIONS).map((e) => ({ ...e, path: text.slice(0, cut) + e.name + (e.kind === "d" ? (windows ? "\\" : "/") : "") }));
      a.more = found.length - a.items.length;
      cx.notify();
    };
    if (!text) return show([], cx);
    cx.spawn(async (cx) => {
      // Not for every key of fast typing.
      await cx.sleep(120);
      if (!now()) return;
      const found = await suggest(this.host(cx), on, cut ? addressPath(text.slice(0, cut), folder, windows) : folder, text.slice(cut)).catch(() => []);
      if (now()) show(found, cx);
    });
  }

  // Tab: takes a suggestion into the address, to go on from there.
  complete(cx) {
    const a = this.address, item = a.items[Math.max(a.at, 0)];
    if (!item) return;
    a.input.set_value(item.path);
    a.input.set_selected_range({ start: item.path.length, end: item.path.length });
    this.suggest(cx);
  }

  // Opens the folder at a typed address, or the folder of a file and a preview of the file.
  // A wrong address stays there to be corrected.
  goTo(typed, cx) {
    const a = this.address, { pane } = a, { on, windows } = pane;
    if (pane === this.local ? pane.loading : this.busy) return;
    if (!typed.trim()) { this.closeAddress(); return cx.notify(); }
    const path = addressPath(typed, pane.folder.path, windows);
    Object.assign(a, { items: [], more: 0, at: -1, last: a.input.value() });
    this.load(cx, pane, async (cx) => {
      const what = await whatIs(this.host(cx), on, path);
      if (what === "none") throw new Error(`${unquoted(typed)}: no such file or folder, or no access to it`);
      if (what === "other") throw new Error(`${unquoted(typed)}: neither a file nor a folder`);
      const cut = nameStart(path, windows), file = what === "file" ? path.slice(cut) : null, from = pane.folder?.path;
      await this.list(file === null ? path : path.slice(0, cut), cx, pane);
      moved(pane.past, from, pane.folder.path);
      pane.selected.clear();
      if (this.address === a) this.closeAddress();
      if (!file || pane.kind === "folder") return;
      pane.selected.add(file);
      if (pane !== this.local) await this.showPreview(file, cx, pane);
    });
  }

  // kind: "files" or "folders" to send, "folder" to save in.
  // Resolves with paths, one folder, or null. Linux gets our own list: without a
  // desktop portal (as in WSL) pickFolder answers null, just like a cancel.
  async pick(kind, cx) {
    if (window()?.platform !== "linux") {
      if (kind === "folders") {
        const folder = await pickFolder({ prompt: "Send" });
        return folder && [folder];
      }
      return kind === "files" ? pickFiles({ prompt: "Send", multiple: true }) : pickFolder({ prompt: "Save here" });
    }
    const host = this.host(cx);
    const folder = await listFolder(host, null, shared(LAST_FOLDER) ?? home()).catch(() => listFolder(host, null, home()));
    const picked = await new Promise((resolve) => {
      this.local = { on: null, windows: false, past: newPast(), selected: new Set(), kind, folder, resolve };
      this.settle(cx);
      cx.notify();
    });
    if (picked) setShared(LAST_FOLDER, this.local.folder.path);
    this.closeAddress();
    this.local = null;
    return picked;
  }

  loadLocal(cx, work) {
    const local = this.local;
    if (!local || local.loading) return;
    local.loading = true;
    this.error = null;
    cx.spawn(async (cx) => {
      try { await work(cx); }
      catch (e) { this.error = message(e); }
      local.loading = false;
      cx.notify();
    });
  }

  finishLocal() {
    const { kind, folder, selected, loading, resolve } = this.local ?? {};
    if (!folder || loading) return;
    if (kind === "folder") resolve(folder.path);
    else if (selected.size) resolve([...selected].map((name) => joinPath(folder.path, name, false)));
  }

  pickAndSend(cx, kind = "files") {
    this.task(cx, "Choose what to send…", async (cx) => {
      const paths = await this.pick(kind, cx);
      if (paths?.length) await this.send(paths, cx);
    });
  }

  // Sends files of this computer into the folder of a pane.
  async send(paths, cx, pane = this) {
    const host = this.host(cx), folder = pane.folder.path;
    // The Windows dialog and drops give Windows paths. (pickFolder converts its own.)
    if (host.wsl) paths = await guestPaths(host, paths);
    const kinds = await whatExists(host, null, paths);
    await this.copy(null, pane.on, folder, paths.map((from, i) => {
      const name = baseName(from, host.windows);
      if (!name) throw new Error(`${from}: a whole disk cannot be sent`);
      return { name, from, to: joinPath(folder, name, pane.windows), folder: kinds[i] === "folder" };
    }), cx);
  }

  // What to call the other one of the two lists: its machine, or its folder if both are of the same one.
  opposite(pane) {
    const { on, folder, windows } = pane === this ? this.side : this;
    return on === pane.on && folder ? baseName(folder.path, windows) || folder.path : placeName(on);
  }

  // Copies or moves from one of the two panes into the folder shown in the other.
  across(names, cx, pane, moving = false) {
    const into = pane === this ? this.side : this;
    // It could not be listed.
    if (!into.folder) return;
    this.rows = [];
    this.task(cx, "Checking…", (cx) => this.save(names, cx, pane, into, moving));
  }

  // The pointer moved, with an entry pressed. `z`: the zoom, as positions are in pixels of the screen.
  dragging(e, cx, z) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== (d.right ? "right" : "left")) return this.dropDrag(cx);
    if (!d.on) {
      if (Math.hypot(e.position.x - d.from.x, e.position.y - d.from.y) < 6) return;
      d.on = true;
      d.names = d.pane.selected.has(d.entry.name) ? [...d.pane.selected] : [d.entry.name];
    }
    const { x, y } = e.local_position, { width, height } = e.bounds, [left, right] = this.both;
    Object.assign(d, { x: x / z, y: y / z, height: height / z, over: x < 0 || y < 0 || x > width || y > height ? null : x < width / 2 ? left : right });
    cx.notify();
  }

  dropDrag(cx) {
    const d = this.drag;
    this.drag = null;
    if (d?.on) cx.notify();
  }

  // Released. Only over the other pane something happens: the left button copies, the right one asks.
  released(right, cx) {
    const d = this.drag;
    if (!d || d.right !== right) return;
    this.drop = d.on;
    this.dropDrag(cx);
    if (!d.on) {
      // Not dragged: the usual menu.
      if (d.menu) { this.menu = d.menu; cx.notify(); }
      return;
    }
    const { names, pane, over } = d;
    if (!over || over === pane) return;
    if (!right) return this.across(names, cx, pane);
    const to = `to ${this.opposite(pane)}`;
    this.menu = { pane, width: 230, at: -1, ...this.fit(d.x + 16, d.y + ADDRESS_END_TWO - 68, 230, 3), items: [
      ["drop-copy", `Copy ${to}`, (cx) => this.across(names, cx, pane)],
      ["drop-move", `Move ${to}`, (cx) => this.across(names, cx, pane, true)],
      ["drop-cancel", "Cancel", () => {}],
    ] };
    cx.notify();
  }

  // Where a menu goes so that all of it is in the window.
  fit(x, y, width, rows) {
    const size = sizeOf(this, this.sizes);
    return { x: Math.max(0, Math.min(x, size.width - width - 6)), y: Math.max(0, Math.min(y, size.height - rows * MENU_ROW - 18)) };
  }

  // Shows a question below the list; resolves with the chosen option's answer.
  // With an input, Enter answers true. options: [[id, label, answer, primary?, danger?]]
  async ask(cx, text, options, input = null) {
    const answer = await new Promise((resolve) => {
      this.question = { text, options, input, answer: resolve, since: Date.now() };
      this.settle(cx);
      cx.notify();
    });
    this.question = null;
    if (input) this.handle.focus();
    cx.notify();
    return answer;
  }

  async relist(cx, pane = this) {
    await this.list(pane.folder.path, cx, pane);
    const there = new Set(pane.folder.entries.filter((e) => e.kind !== "o").map((e) => e.name));
    for (const name of pane.selected) if (!there.has(name)) pane.selected.delete(name);
  }

  // The right-click menu. On a selected file it is about all the selected ones; beside the files, on none.
  menuItems({ entry, pane, items }) {
    if (items) return items;
    const create = ["new-folder", "New folder…", (cx) => this.newFolder(cx, pane)];
    if (!entry) return [create];
    const names = pane.selected.has(entry.name) ? [...pane.selected] : [entry.name], many = names.length > 1;
    const across = (id) => [id, `Copy ${many ? `${plural(names.length)} ` : ""}to ${this.opposite(pane)}`, (cx) => this.across(names, cx, pane)];
    return [
      ...(many ? [] : [entry.kind === "d" ? ["open", "Open", (cx) => this.open(this.path(entry.name, pane), cx, pane)] : ["preview", "Preview", (cx) => this.preview(entry, cx, pane)]]),
      ...(this.side ? [across("across")]
        : this.on ? [["download", many ? `Download ${plural(names.length)}…` : "Download…", (cx) => this.download(cx, names)]] : []),
      ["copy", many ? `Copy ${names.length} paths` : "Copy path", (cx) => this.copyPaths(names, cx, pane)],
      ...(many ? [] : [["rename", "Rename…", (cx) => this.rename(entry, cx, pane)]]),
      create,
      ["delete", many ? `Delete ${plural(names.length)}…` : "Delete…", (cx) => this.remove(names, cx, pane)],
    ];
  }

  // Full paths on the machine, a line each.
  copyPaths(names, cx, pane) {
    const paths = names.map((name) => this.path(name, pane));
    cx.write_to_clipboard(paths.join("\n"));
    this.error = null;
    this.note = paths.length === 1 ? `Copied ${paths[0]}` : `Copied ${paths.length} paths`;
    cx.notify();
  }

  choose(item, cx) {
    this.menu = null;
    cx.notify();
    item[2](cx);
  }

  rename(entry, cx, pane) {
    this.task(cx, "Renaming…", async (cx) => {
      const input = InputState.new({ value: entry.name }), dot = entry.kind === "f" ? entry.name.lastIndexOf(".") : -1;
      input.set_selected_range({ start: 0, end: dot > 0 ? dot : entry.name.length });
      input.on("submit", () => this.question?.answer(true));
      input.focus();
      const yes = await this.ask(cx, `New name for ${entry.name}`, [["ft-cancel", "Cancel", false], ["ft-yes", "Rename", true, true]], input);
      const name = input.value();
      if (!yes || name === entry.name) return;
      await rename(this.host(cx), pane.on, pane.folder.path, entry.name, name);
      await this.relist(cx, pane);
    });
  }

  // In the folder shown.
  newFolder(cx, pane) {
    this.task(cx, "Making the folder…", async (cx) => {
      const input = InputState.new({ placeholder: "Folder name" });
      input.on("submit", () => this.question?.answer(true));
      input.focus();
      const yes = await this.ask(cx, `New folder in ${pane.folder.path}`, [["ft-cancel", "Cancel", false], ["ft-yes", "Create", true, true]], input);
      const name = input.value();
      if (!yes || !name) return;
      await makeFolder(this.host(cx), pane.on, pane.folder.path, name);
      await this.relist(cx, pane);
      this.note = `Created ${name}`;
    });
  }

  isFolder(name, pane = this) { return pane.folder.entries.some((e) => e.kind === "d" && e.name === name); }

  remove(names, cx, pane) {
    this.task(cx, "Looking at what is in there…", async (cx) => {
      const { on } = pane, host = this.host(cx), at = pane.folder.path;
      const folders = names.filter((name) => this.isFolder(name, pane)), files = names.filter((name) => !folders.includes(name));
      const paths = (list) => list.map((name) => this.path(name, pane));
      const inside = folders.length ? await countIn(host, on, paths(folders)) : 0;
      const all = inside === null ? "everything" : inside === 1 ? "the 1 file or folder" : `all ${inside} files and folders`;
      const what = names.length > 1 ? `${plural(names.length)} (${shorten(names)})${inside === 0 ? "" : `, with ${all} in the folders,`}`
        : !folders.length ? names[0] : inside === 0 ? `the empty folder ${names[0]}` : `the folder ${names[0]} and ${all} in it`;
      this.busy = "Deleting…";
      if (!await this.ask(cx, `Delete ${what} from ${placeName(on)}, in ${at}? This cannot be undone: nothing goes to the trash.`,
        [["ft-cancel", "Cancel", false], ["ft-yes", "Delete", true, false, true]])) return;
      try {
        await remove(host, on, paths(files), false);
        await remove(host, on, paths(folders), true);
        this.note = `Deleted ${names.length > 1 ? plural(names.length) : names[0]} from ${placeName(on)}`;
      }
      // Some may be gone even if one could not be deleted.
      finally { await this.relist(cx, pane).catch(() => {}); }
    });
  }

  preview(entry, cx, pane = this) {
    this.task(cx, "Preparing the preview…", (cx) => this.showPreview(entry.name, cx, pane));
  }

  // Herdr places a window by the size it had when last drawn, so one that has just grown
  // from the small one is drawn once more, or it could reach out of the screen.
  settle(cx, grown = Boolean(this.quick)) {
    if (grown) cx.spawn(async (cx) => {
      for (let i = 0; i < 2; i++) { await cx.sleep(40); cx.notify(); }
    });
  }

  // Previews or downloads the file that text selected in the terminal names, and closes.
  // A folder to preview opens as usual.
  useSelected(text, download, start, cx) {
    const paths = pathsIn(text, this.windows);
    const quick = this.quick = { name: paths[0] ?? text.slice(0, 200), missing: false, from: start, download };
    this.busy = "Looking for the file…";
    cx.spawn(async (cx) => {
      try {
        const host = this.host(cx);
        // Programs name files from the folder they run in, or from the top of the project.
        const folders = start ? [...new Set([start, await projectFolder(host, this.on, start)])] : [""];
        const found = await firstPath(host, this.on, paths.flatMap((p) => folders.map((folder) => folder ? addressPath(p, folder, this.windows) : p.replace(/^~[\\/]+/, "")).filter(Boolean)));
        if (found?.kind === "other") throw new Error("This is neither a file nor a folder.");
        if (found && download) {
          const name = quick.name = baseName(found.path, this.windows), parent = parentOf(found.path, this.windows);
          if (!name || parent === null) throw new Error("This is the whole disk. Select a file or folder.");
          // Shown behind a question.
          this.folder = await listFolder(host, this.on, parent).catch(() => ({ path: parent, entries: [], limited: false }));
          if (!this.folder.entries.some((e) => e.name === name)) this.folder.entries.push({ kind: found.kind === "folder" ? "d" : "f", name, size: null, modified: null });
          const done = await this.save([name], cx);
          // null: they changed their mind.
          if (done || done === null || quick.stopped) return closeOverlay(props().overlay);
          this.error ??= this.rows[0]?.error ?? "This file could not be downloaded.";
        } else if (found?.kind === "folder") {
          this.folder = await listFolder(host, this.on, found.path);
          this.quick = null;
        } else if (found) {
          quick.name = baseName(found.path, this.windows);
          this.folder = { path: parentOf(found.path, this.windows), entries: [], limited: false };
          await this.showPreview(quick.name, cx);
          if (this.note || quick.stopped) return closeOverlay(props().overlay);
          this.error = this.rows[0]?.error ?? "This file could not be opened.";
        } else quick.missing = true;
      } catch (e) {
        if (quick.stopped) return closeOverlay(props().overlay);
        this.error = message(e);
      }
      this.busy = null;
      cx.notify();
      if (!quick.missing) return;
      await cx.sleep(5000);
      closeOverlay(props().overlay);
    });
  }

  // Shows a file in this window: { path, name, kind, size, text, cut, image, editor, source, folder, actual }.
  // `source` is an image's copy, as Herdr can only show one from its own folder.
  show(path, cx) {
    const old = this.viewing, view = this.viewing = { path, name: baseName(path, this.windows) };
    const now = () => this.viewing === view;
    this.folder = { path: parentOf(path, this.windows) ?? path, entries: [{ kind: "f", name: view.name, size: null, modified: null }], limited: false };
    this.error = this.note = null;
    this.rows = [];
    this.busy = "Opening…";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.forget(old);
        const host = this.host(cx), found = await look(host, this.on, path, view.name);
        if (!now()) return;
        Object.assign(view, found);
        this.folder.entries[0].size = found.size;
        if (found.kind === "text") {
          const t = theme();
          view.editor = EditorState.new({ value: found.text, language: language(view.name), readonly: true, folding: false, soft_wrap: true,
            syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        } else if (found.kind === "image") {
          view.folder = await newImageFolder(appHome(), window()?.platform === "windows");
          const [to] = host.wsl ? await guestPaths(host, [view.folder.file]) : [view.folder.file];
          if (!this.on) await copyHere(host, path, to);
          else {
            const [done] = await this.run(this.on, null, [{ name: view.name, from: path, to, replace: false, size: found.size }], cx);
            this.rows = [];
            if (view.stopped) {
              await this.forget(view);
              return closeOverlay(props().overlay);
            }
            if (!done.ok) throw new Error(done.error);
          }
          if (!now()) return this.forget(view);
          view.source = view.folder.source;
        }
      } catch (e) { if (now()) this.error = message(e); }
      if (!now()) return;
      this.busy = null;
      cx.notify();
      if (!view.folder) return;
      // Herdr keeps an image it has shown in memory, so the copy can go. It doesn't say when it has read it.
      if (view.source) await cx.sleep(3000);
      await dropImageFolder(view.folder);
    });
  }

  // Frees what a shown file took.
  async forget(view) {
    view?.editor?.release();
    if (view?.folder) await dropImageFolder(view.folder);
  }

  // A link in a shown text: a web address, or another file beside this one.
  follow(url, cx) {
    if (/^(https?|mailto):/i.test(url)) return cx.open_url(url);
    if (/^[a-z][a-z0-9+.-]+:/i.test(url) || this.busy || this.job) return;
    let path = url.replace(/[?#].*$/s, "");
    try { path = decodeURIComponent(path); } catch { /* as it is */ }
    if (path) this.show(addressPath(path, this.folder.path, this.windows), cx);
  }

  // Copies the file to a temporary folder and opens it with this computer's app for it.
  async showPreview(file, cx, pane = this) {
    this.busy = "Preparing the preview…";
    cx.notify();
    const host = this.host(cx), { on } = pane, from = this.path(file, pane);
    if (!opensAsIs(file) && !await looksLikeText(host, on, from))
      throw new Error(`${file}: there is no safe preview for this type${on ? ". Download it instead" : ""}`);
    const place = await previewFolder(host);
    let opened = false;
    try {
      const name = previewName(file, Boolean(place.windows));
      const to = joinPath(place.folder, name, host.windows);
      if (!on) await copyHere(host, from, to);
      else if (!(await this.run(on, null, [{ name: file, from, to, replace: false }], cx))[0].ok) return;
      this.busy = "Opening…";
      cx.notify();
      await openPreview(host, place, name);
      opened = true;
      this.rows = [];
      this.note = `Opened a read-only copy of ${file}`;
    } finally { if (!opened) await dropPreview(host, place); }
  }

  // Where the copies are, to look at them or delete them.
  previews(cx) {
    this.task(cx, "Opening the temp folder…", async (cx) => { this.note = `Opened ${await openPreviews(this.host(cx))}`; });
  }

  download(cx, names = [...this.selected]) {
    this.task(cx, "Choose a folder…", (cx) => this.save(names, cx));
  }

  // Copies or moves files of a pane into another one, or to a folder of this computer it asks for.
  // Resolves with whether all went well, or null if they cancelled.
  async save(names, cx, pane = this, into = null, moving = false) {
    this.busy = into ? "Checking…" : "Choose a folder…";
    cx.notify();
    const host = this.host(cx), from = pane.folder.path, to = into?.on ?? null, windows = !to && host.windows;
    const folders = new Set(names.filter((name) => this.isFolder(name, pane)));
    // Of folders the size is not known.
    const sizes = new Map(pane.folder.entries.filter((e) => e.kind === "f").map((e) => [e.name, e.size]));
    const checkNames = (windows) => {
      for (const name of names) {
        const bad = badLocalName(name, windows);
        if (bad) throw new Error(`${name}: ${bad}`);
      }
    };
    checkNames(windows);
    const folder = into ? into.folder.path : await this.pick("folder", cx);
    if (!folder) return null;
    // From WSL too, a Windows drive holds only names Windows can use.
    if (!to && !windows && await onWindowsDisk(host, folder)) checkNames(true);
    let files = names.map((name) => ({ name, from: joinPath(from, name, pane.windows), to: joinPath(folder, name, windows), folder: folders.has(name), size: sizes.get(name) }));
    // On one machine, or if the original goes, it matters whether it is the same folder.
    if (moving || pane.on === to) {
      const how = await lies(host, pane.on, files.map((f) => f.from), to, folder);
      const around = files.find((_f, i) => how[i] === "around");
      if (around) throw new Error(`${around.name}: a folder can't go into itself`);
      const here = files.filter((_f, i) => how[i] === "here");
      if (here.length && moving) throw new Error(`Already in this folder: ${shorten(here.map((f) => f.name))}`);
      // A copy beside the original gets another name.
      if (here.length) {
        const free = await freePaths(host, to, here);
        files = files.map((f) => (here.includes(f) ? { ...f, to: free[here.indexOf(f)] } : f));
      }
    }
    return this.copy(pane.on, to, folder, files, cx, moving);
  }

  // From one machine to another, or null for this computer. Resolves like `save`.
  async copy(from, to, folder, files, cx, moving = false) {
    const host = this.host(cx);
    this.busy = "Checking…";
    cx.notify();
    const kinds = await whatExists(host, to, files.map((f) => f.to));
    const existing = new Set(files.filter((_f, i) => kinds[i] !== "none").map((f) => f.to));
    if (existing.size) {
      const clashes = files.filter((f) => existing.has(f.to)), folders = clashes.filter((f) => f.folder).length;
      // A file never takes the place of a folder, nor a folder that of a file.
      const alike = files.every((f, i) => kinds[i] === "none" || (kinds[i] === "folder") === Boolean(f.folder));
      const replace = folders === clashes.length ? "Merge" : folders ? "Replace and merge" : "Replace";
      const answer = await this.ask(cx, `Already there: ${shorten(clashes.map((f) => f.name))}${folders && alike ? ". Merging replaces files of the same name and keeps the others." : ""}`,
        [["ft-cancel", "Cancel", false], ["ft-skip", "Skip", "skip"], ["ft-both", "Keep both", "both", !alike], ...(alike ? [["ft-replace", replace, "replace", true]] : [])]);
      if (!answer) return null;
      if (answer === "skip") files = files.filter((f) => !existing.has(f.to));
      if (answer === "both") {
        const free = await freePaths(host, to, clashes);
        files = files.map((f) => (existing.has(f.to) ? { ...f, to: free[clashes.indexOf(f)] } : f));
        existing.clear();
      }
      if (!files.length) return null;
    }
    const verb = moving ? "Moved" : from === to || (from && to) ? "Copied" : to ? "Sent" : "Downloaded";
    const results = await this.run(from, to, allowReplacing(files, existing), cx, moving);
    const ok = results.filter((r) => r.ok).length;
    const place = to ? `${to}: ${folder}` : folder;
    const warned = results.findIndex((r) => r.warning);
    if (warned >= 0) this.error = moving ? `${files[warned].name}: copied, but the original is still there (${results[warned].warning})` : `${files[warned].name}: not everything could be copied (${results[warned].warning})`;
    if (ok) this.note = `${verb} ${ok} of ${plural(results.length)} to ${place}`;
    notify({ title: `${verb} ${ok} of ${plural(results.length)}`, body: place, level: ok === results.length && warned < 0 ? "success" : "warning" });
    if (this.side) {
      const windows = !from && host.windows;
      for (const pane of this.both) {
        if (pane.on === from) for (const { from: path } of files) pane.selected.delete(baseName(path, windows));
        if (pane.folder && (pane.on === to || pane.on === from)) await this.relist(cx, pane);
      }
    } else if (to === this.on) {
      await this.list(this.folder.path, cx);
      this.selected.clear();
    }
    return ok === results.length && warned < 0;
  }

  // Copies the files, showing them and their progress.
  async run(from, to, files, cx, moving = false) {
    // The installer replaces this window's code, which would cut the copying short.
    if (Math.abs(Date.now() - (shared("herdr-files.updating") || 0)) < 60000) throw new Error("herdr-files is being updated. Try again in a minute.");
    this.rows = files.map((f) => ({ name: f.name, size: f.size, state: "waiting" }));
    this.job = { verb: moving ? "Moving" : from === to || (from && to) ? "Copying" : to ? "Sending" : "Downloading" };
    this.busy = null;
    cx.notify();
    // The Updates window waits for this: an update loads this window anew.
    const { job } = this;
    // Left to run out at the end: another window may be copying too.
    setShared("herdr-files.busy-transfer", Date.now());
    cx.spawn(async (cx) => { while (await cx.sleep(1000), this.job === job) setShared("herdr-files.busy-transfer", Date.now()); });
    try {
      const host = this.host(cx);
      // On one machine scp is not needed, so any connection will do.
      const machine = async (on) => on && (from === to ? { name: on } : findMachine(host, on));
      const results = await carry(host, await machine(from), await machine(to), files, this.job, (i, change) => {
        // A redraw repaints the whole window, so only when something changed.
        const row = this.rows[i];
        if (row.state === change.state && row.percent === change.percent && row.speed === change.speed && row.left === change.left) return;
        Object.assign(row, { speed: undefined, left: undefined }, change);
        cx.notify();
      }, moving);
      results.forEach((r, i) => { if (!r.ok) Object.assign(this.rows[i], { state: "failed", error: r.error }); });
      return results;
    } catch (e) {
      for (const row of this.rows) if (row.state !== "done" && row.state !== "failed") Object.assign(row, { state: "failed", error: "not copied" });
      throw e;
    } finally { this.job = null; }
  }

  // For the bar at the bottom: { share, text }, by size if all sizes are known.
  progress() {
    const rows = this.rows, sized = rows.every((r) => r.size > 0), weight = (r) => (sized ? r.size : 1);
    const part = (r) => (r.state === "done" || r.state === "failed" || r.state === "unpacking" || r.state === "removing" ? 1 : (r.percent ?? 0) / 100);
    const share = rows.reduce((sum, r) => sum + weight(r) * part(r), 0) / rows.reduce((sum, r) => sum + weight(r), 0);
    const at = rows.findIndex((r) => r.state === "packing" || r.state === "copying" || r.state === "unpacking" || r.state === "removing"), row = rows[at];
    if (!row) return { share, text: `${this.job.verb}…` };
    const doing = { packing: "Packing", copying: this.job.verb, unpacking: "Unpacking", removing: "Deleting the original of" }[row.state];
    return { share, text: `${doing} ${row.name}${rows.length > 1 ? ` (${at + 1} of ${rows.length})` : ""}`,
      detail: [row.speed, row.left && `${row.left} left`, `${Math.floor(share * 100)}%`].filter(Boolean).join("  ·  ") };
  }

  stop(cx) {
    const job = this.job;
    if (job) cx.spawn(async (cx) => { await cancel(this.host(cx), job); });
  }

  // Closed some other way (app quit, layout switch): stop scp. A temporary
  // .herdr-part-… folder may stay behind; nothing is left under a real name.
  async close(cx) {
    gone(this);
    const view = this.viewing;
    this.viewing = null;
    if (this.job) await abandon(this.host(cx), this.job);
    await this.forget(view);
  }

  quit(cx) { this.leave(cx, true); }

  // `close`: with the button and not Esc, which leaves the panel where it is.
  leave(cx, close = false) {
    if (this.quick && this.job) { this.quick.stopped = true; this.stop(cx); }
    // An image still on its way: closed once the copying has cleaned up, see `show`.
    else if (this.viewing?.folder && !this.viewing.source && this.job) { this.viewing.stopped = true; this.stop(cx); }
    else if (this.drag?.on) this.drag = null;
    else if (this.menu) this.menu = null;
    else if (this.address) this.closeAddress();
    else if (this.question) this.question.answer(false);
    else if (this.local) this.local.resolve(null);
    // In the panel it goes on, seen or not.
    else if (this.docked) close && hidePanel();
    else if (this.job) this.error = "A transfer is running. Stop it before closing.";
    else return closeOverlay(props().overlay);
    cx.notify();
  }

  get sizes() { return this.side && !this.viewing ? TWO : { key: this.viewing ? VIEW_SIZE : SIZE, start: START_SIZE, least: LEAST }; }

  // A click selects. A double-click opens a folder, and shows a file in a window of its own.
  click(entry, click, cx, pane) {
    // It was dragged and brought back.
    if (this.drop) return;
    const select = Boolean(click?.modifiers?.control || click?.modifiers?.platform), again = (click?.click_count ?? 1) > 1 && !select;
    if (!again) {
      this.clicked = entry;
      return this.toggle(entry, cx, pane);
    }
    // After a folder has opened, a further click may land on what is in it.
    if (this.clicked !== entry) return;
    this.toggle(entry, cx, pane);
    if (click.click_count !== 2) return;
    if (entry.kind === "d") return this.open(this.path(entry.name, pane), cx, pane);
    if (pane !== this.local) openOverlay({ mod: "file-transfer", kind: "window", key: "herdr-files-view", props: { terminal: this.terminal, machine: pane.on ?? "", view: this.path(entry.name, pane) } });
  }

  // Selects an entry, or no longer.
  toggle({ kind, name }, cx, pane) {
    if (this.drop || kind === "o" || pane.kind === "folder") return;
    if (!pane.selected.delete(name)) pane.selected.add(name);
    cx.notify();
  }

  render(_cx) {
    if (this.moved) return div();
    const t = theme(), { docked } = this, size = docked ? this.room : sizeOf(this, this.sizes);
    // In the panel there may be little room.
    const narrow = docked && size.width < NARROW, bare = docked && size.width < BARE, pad = docked ? 12 : 16;
    const idle = !this.busy && !this.job && !this.question && Boolean(this.folder);
    // A press that reaches the window drags it, so controls stop theirs.
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const button = (id, label, enabled, primary, onClick) =>
      hold(h_flex().id(id)).h(32).px(14).flex_none().items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
        .when(!enabled, (el) => el.opacity(0.45))
        .child(label);

    const { local } = this, side = local ? null : this.side, drag = side && this.drag?.on ? this.drag : null, zoom = Number(settings()?.zoom) || 1;
    // The room of a list, and whether it is little.
    const inner = size.width - 2 * pad, wide = side ? Math.floor((inner - GAP) / 2) : inner, tight = side ? wide < 440 : narrow;
    const usable = (e) => e.kind === "d" || (e.kind === "f" && local?.kind !== "folder");

    // In the usual font a 1 is narrower than other digits, so columns of numbers would be ragged.
    const figures = (width, text) => h_flex().w(width).flex_none().justify_end().whitespace_nowrap().font_family(MONO).text_size(11.5).text_color(t.muted).child(text);

    // Its shape tells what a file is, a color that a double-click shows it here.
    const icon = (e, plain) => {
      if (e.kind === "d") return svg("mods/file-transfer/folder.svg").size(16).flex_none().text_color(t.accent);
      const type = e.kind === "f" ? fileType(e.name, e.size) : { icon: "unsupported", opens: "no" };
      const color = { code: t.ansi3, markdown: t.ansi5, image: t.ansi2, file: t.ansi6 }[type.icon];
      return svg(`mods/file-transfer/${type.icon}.svg`).size(16).flex_none().text_color(type.opens === "here" && !plain ? color : type.opens === "no" ? t.dim : t.muted);
    };
    const hint = (e, on) => {
      const { label, opens } = fileType(e.name, e.size);
      return `${label}: ${{ here: "double-click to see it here", app: "Preview in the right-click menu opens it in your app", maybe: "a double-click shows it if it is text", no: `there is no viewer or preview for it${on ? ", download it" : ""}` }[opens]}`;
    };

    const entry = (pane) => (e) => {
      const on = pane.selected.has(e.name);
      return h_flex().id(`entry-${e.name}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
        .when(on, (el) => el.bg(t.selected))
        .when(this.menu?.pane === pane && this.menu.entry?.name === e.name, (el) => el.bg(t.hover))
        // The window's own handler, called next, knows where in it that is.
        .when(idle && !local && usable(e), (el) => el.on_mouse_down("right", (press) => {
          this.menu = { pane, entry: e, x: 0, y: 0, at: -1 };
          // With two lists it may be the start of a drag, so the menu waits for the release.
          this.drag = side ? { pane, entry: e, right: true, from: press.position, on: false, menu: this.menu } : null;
        }))
        .on_mouse_down("left", (press) => {
          this.drop = false;
          // So that Esc comes here, and not to a terminal.
          if (idle && !address) this.handle.focus();
          this.drag = idle && side && usable(e) ? { pane, entry: e, right: false, from: press.position, on: false } : null;
        })
        .when(!usable(e), (el) => el.opacity(0.45))
        .when(usable(e) && !this.menu && !drag, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
        .when(usable(e), (el) => el.on_click((click, cx) => this.click(e, click, cx, pane)))
        // Wider than it looks, so that it is easy to hit.
        .child(h_flex().id(`pick-${e.name}`).w(24).h(28).ml(-4).flex_none().items_center().justify_center()
          .when(usable(e) && local?.kind !== "folder", (el) => el.on_click((_e, cx) => { cx.stop_propagation(); this.toggle(e, cx, pane); })
            .child(h_flex().size(14).items_center().justify_center().rounded(4).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
              .when(on, (el) => el.child(svg("mods/file-transfer/check.svg").size(10).text_color(t.background))))))
        .child(div().id(`icon-${e.name}`).flex_none().when(e.kind === "f" && !local && !drag, (el) => el.tooltip(hint(e, pane.on))).child(icon(e, Boolean(local))))
        .child(div().flex_1().min_w(0).truncate().child(e.name))
        // "B" gets the width of "KB", so that the units are below each other too.
        .child(figures(tight ? 56 : 72, e.kind === "f" && e.size !== null ? sizeText(e.size).replace(/ B$/, " B\u00a0") : ""))
        .child(figures(tight ? 42 : 118, e.modified === null ? "" : tight ? shortDate(dateText(e.modified)) : dateText(e.modified)));
    };

    // The names of the columns. A click sorts by one, another click turns the order round.
    const header = (pane) => {
      const second = pane === side, sort = sorting(second);
      return h_flex().h(28).flex_none().px(14).gap(8).items_center().border_b_1().border_color(t.border)
        .children(COLUMNS.map(([by, label, roomy, little]) => {
          const width = tight ? little : roomy, on = sort.by === by, arrow = div().w(9).flex_none().text_color(t.accent).child(on ? (sort.descending ? "↓" : "↑") : "");
          return hold(h_flex().id(`ft-sort-${by}`)).h(28).gap(4).items_center().text_size(12).cursor_pointer()
            .accessibility_label(`Sort by ${label.toLowerCase()}`).tooltip(on ? "Click to turn the order round" : `Sort by ${label.toLowerCase()}`)
            .text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_medium()).hover((s) => s.text_color(t.accent))
            // The biggest and the newest are what one looks for.
            .on_click((_e, cx) => { setShared(sortKey(second), { by, descending: on ? !sort.descending : by !== "name" }); cx.notify(); })
            .when(width === undefined, (el) => el.flex_1().min_w(0).pl(28).child(label).child(arrow))
            .when(width !== undefined, (el) => el.w(width).flex_none().justify_end().child(arrow).child(label));
        }));
    };

    const address = this.address, addressEnd = side ? ADDRESS_END_TWO : ADDRESS_END, editable = local ? !local.loading : idle;
    const question = this.question, menu = idle ? this.menu : null, items = menu ? this.menuItems(menu) : [];
    const label = { waiting: "waiting", packing: "packing…", unpacking: "unpacking…", removing: "deleting the original…", done: "done", failed: "failed" };
    const progress = this.job ? this.progress() : null;

    // Our own list of folders and questions need the whole window.
    if (this.quick && !local && !question) {
      const { name, missing, from, download } = this.quick, { width } = sizeOf(this, QUICK);
      return resizable(v_flex().id("file-transfer-preview"), this, QUICK).track_focus(this.handle).p(16).gap(10).text_size(13).text_color(t.foreground)
        .on_key_down((e, cx) => {
          if (e.key !== "escape" && !(e.key === "enter" && !this.busy && !this.job)) return;
          cx.stop_propagation();
          this.leave(cx);
        })
        .child(h_flex().items_center().gap(8)
          .child(div().flex_1().min_w(0).text_size(15).font_semibold().when(missing || Boolean(this.error), (el) => el.text_color(t.ansi1))
            .child(missing ? "File not found" : this.error ? (download ? "Not downloaded" : "No preview") : download ? "Download" : "Preview"))
          .child(this.job ? button("ft-close", "Stop", true, false, (cx) => this.leave(cx)) : closeButton("ft-close", (cx) => this.leave(cx))))
        .child(div().w(width - 32).truncate().text_ellipsis_start().font_family(MONO).text_size(12).child(name))
        .when(missing, (el) => el.child(div().text_color(t.muted).child(`There is no such file on ${this.on ?? "this computer"}${from ? `, looking from ${from}` : ""}.`)))
        .when(Boolean(this.error), (el) => el.child(div().child(this.error)))
        .when(Boolean(this.busy), (el) => el.child(div().text_color(t.muted).child(this.busy)))
        .when(Boolean(progress), (el) => el
          .child(div().text_color(t.muted).child(progress.detail || progress.text))
          .child(div().w(width - 32).h(8).rounded(4).bg(t.hover).child(div().h(8).w(Math.max(8, (width - 32) * progress.share)).rounded(4).bg(t.accent))));
    }

    const frame = (el) => (docked ? measured(el, this) : resizable(el, this, this.sizes));
    if (this.viewing && !local && !question) return frame(renderViewer(this, { t, size, button, hold, progress }));

    const workspace = (pane) => (pane === this && pane.on === this.rootOn ? this.root : "");
    const addressBar = (pane) => h_flex().flex_none().items_center().gap(8)
        .child(h_flex().flex_1().min_w(0).h(34).items_center().rounded(8).border_1().border_color(address?.pane === pane ? t.accent : t.input).bg(t.background).overflow_hidden()
          .child(hold(h_flex().id("ft-home")).h_full().px(11).gap(7).flex_none().items_center().border_r_1().border_color(t.input).bg(t.raised)
            .tooltip(workspace(pane) ? `Workspace folder: ${workspace(pane)}` : `The home folder on ${placeName(pane.on)}`)
            .when(idle || Boolean(local), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.open(workspace(pane) || null, cx, pane)))
            .when(!idle && !local, (el) => el.opacity(0.45))
            .child(svg("mods/file-transfer/home.svg").size(15).flex_none().text_color(t.accent)).when(!tight, (el) => el.child("Home")))
          // The end of a long path says more than its start.
          .child(address?.pane === pane
            ? hold(div().id("ft-address-edit")).key_context("FileTransferAddress").on_action("file_transfer_complete", (_e, cx) => this.complete(cx)).flex_1().min_w(0).child(Input.new(address.input).h(32).px(11).text_size(14).text_color(t.foreground))
            : hold(div().id("ft-address")).accessibility_label("Address").flex_1().min_w(0).px(11).truncate().text_ellipsis_start().text_size(14).font_medium()
              .when(editable, (el) => el.cursor_text().tooltip("Click to type or paste a path").on_click((_e, cx) => this.editAddress(cx, pane)))
              .child(pane.folder?.path ?? "")))
        .child(refreshButton("ft-refresh", idle || Boolean(local), (cx) => pane.folder && this.open(pane.folder.path, cx, pane), tight).h(34));
    const list = (pane) => {
      const { folder } = pane, parent = folder ? parentOf(folder.path, pane.windows) : null, target = Boolean(drag) && drag.over === pane && drag.pane !== pane;
      const { by, descending } = sorting(pane === side);
      const rows = hold(v_flex().id("ft-list")).flex_1().min_h(0).p(6).overflow_y_scrollbar()
        // After an entry's own handler, so only where there is none.
        .when(idle && !local, (el) => el.on_mouse_down("right", () => { this.menu ??= { pane, entry: null, x: 0, y: 0, at: -1 }; }))
        .when(parent !== null, (el) => el.child(h_flex().id("ft-parent").h(28).flex_none().px(8).gap(8).items_center().rounded(7)
          .accessibility_label("Parent folder").cursor_pointer().hover((s) => s.bg(t.hover)).on_click((click, cx) => { if (click?.click_count === 2) this.open(parent, cx, pane); })
          .child(div().w(20).flex_none())
          .child(svg("mods/file-transfer/folder.svg").size(16).flex_none().text_color(t.accent))
          .child(div().flex_1().child(".."))))
        .children(sortEntries(folder?.entries ?? [], by, descending).map(entry(pane)))
        .when(Boolean(folder) && !folder.entries.length, (el) => el.child(div().p(8).text_color(t.dim).child("Empty folder")))
        .when(!folder && pane === side, (el) => el.child(div().p(8).text_color(t.dim).child(pane.busy ? `Opening ${placeName(pane.on)}…` : "Not available. Choose another computer above, or press Home to try again.")))
        .when(Boolean(folder?.limited), (el) => el.child(div().p(8).text_color(t.dim).child(`Only the first ${LIST_LIMIT} entries are shown`)));
      return v_flex().flex_1().min_h(0).rounded(9).border_1().border_color(target ? t.accent : t.border).bg(target ? `${t.accent}14` : t.background).overflow_hidden()
        .child(header(pane)).child(rows);
    };
    const dropped = (el, pane = this) => el.on_drop((event, cx) => {
      if (!idle || !pane.on || !event.paths.length) return;
      this.closeAddress();
      this.task(cx, "Checking…", (cx) => this.send(event.paths, cx, pane));
    });
    const machineAddress = (on) => this.machines?.find((m) => m.name === on)?.address;
    // Whose files a list shows, and the choice of another.
    const chooser = (pane, i) => {
      const { on } = pane, address = machineAddress(on), can = !this.busy && !this.job && !question;
      const target = drag && drag.over === pane && drag.pane !== pane;
      return h_flex().flex_none().child(hold(h_flex().id("ft-machine")).h(28).max_w(wide).px(8).gap(7).items_center().rounded(7).border_1().border_color(target ? t.accent : t.border).bg(t.raised)
        .accessibility_label(`Files of ${placeName(on)}. Choose another computer`).tooltip("Choose whose files to show")
        .when(can, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.chooseMachine(cx, pane, pad + i * (wide + GAP), ADDRESS_END_TWO - 40, Math.min(wide, 320))))
        .when(!can, (el) => el.opacity(0.45))
        .child(svg(`mods/file-transfer/${on ? "server" : "computer"}.svg`).size(15).flex_none().text_color(target ? t.accent : t.muted))
        .child(div().flex_none().font_semibold().child(on ?? "This computer"))
        .when(Boolean(address), (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(address)))
        .child(svg("mods/file-transfer/chevron.svg").size(12).flex_none().text_color(t.muted)));
    };

    return frame(v_flex().id("file-transfer").track_focus(this.handle).relative().p(pad).gap(10).text_size(13).text_color(t.foreground)
      .on_mouse_down("right", (e, cx) => {
        if (!this.menu || !e.local_position || !e.bounds) return;
        cx.stop_propagation();
        this.handle.focus();
        const height = this.menuItems(this.menu).length * MENU_ROW + 12, z = zoom;
        this.menu.x = Math.max(0, Math.min(e.local_position.x / z, e.bounds.width / z - MENU_WIDTH - 6));
        this.menu.y = Math.max(0, Math.min(e.local_position.y / z, e.bounds.height / z - height - 6));
        if (this.drag?.menu) this.menu = null;
        cx.notify();
      })
      .on_key_down((e, cx) => {
        if (menu && (e.key === "down" || e.key === "up")) {
          menu.at = e.key === "down" ? (menu.at + 1) % items.length : (Math.max(menu.at, 0) + items.length - 1) % items.length;
          cx.notify();
        } else if (menu && e.key === "enter") {
          if (items[menu.at]) this.choose(items[menu.at], cx);
        } else if (address?.items.length && (e.key === "down" || e.key === "up")) {
          // -1: none, only what was typed.
          const n = address.items.length + 1;
          address.at = (address.at + 1 + (e.key === "down" ? 1 : n - 1)) % n - 1;
          cx.notify();
        } else if (e.key === "l" && (e.modifiers.control || e.modifiers.platform)) this.editAddress(cx);
        else if (e.key === "escape") this.leave(cx);
        else return;
        cx.stop_propagation();
      })
      .on_mouse_down("back", (_e, cx) => { cx.stop_propagation(); this.step("back", cx); })
      .on_mouse_down("forward", (_e, cx) => { cx.stop_propagation(); this.step("forward", cx); })
      // With two lists, each takes them for itself.
      .when(!side, (el) => dropped(el))
      .child(titleBar(h_flex().id("ft-title"), "file-transfer", () => this.about(), this.wait).flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(docked ? 14 : 15).font_semibold().child(local ? `${narrow ? "C" : "This computer: c"}hoose ${local.kind === "files" ? "what to send" : "where to save"}` : side ? "Files" : `Files on ${placeName(this.on)}${!narrow && machineAddress(this.on) ? `  ·  ${machineAddress(this.on)}` : ""}`))
        .when(!local, (el) => el.child(headButton("ft-previews", "previews", "Temp folder", "Open the folder with the files you previewed, on this computer. The next preview deletes those older than a day", narrow || size.width < 640)
          .border_color(t.input).bg(t.raised).text_color(t.foreground)
          .when(idle, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.previews(cx))).when(!idle, (el) => el.opacity(0.45))))
        .when(!local && (docked || props()?.main === true), (el) => el.child(headButton("ft-side", "panels", "Second panel", this.wait ?? (side ? "Back to one list" : `Two lists side by side, of any two computers${docked ? ", in a floating window" : ""}`), bare || narrow)
          .border_color(side ? `${t.accent}59` : t.input).bg(side ? t.selected : t.raised).text_color(side ? t.accent : t.foreground)
          .when(!this.wait, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggleSide(cx))).when(Boolean(this.wait), (el) => el.opacity(0.45))))
        .children([dockButton("file-transfer", () => this.about(), this.wait, bare), closeButton("ft-close", (cx) => this.leave(cx, true), bare)].filter(Boolean)))
      .when(!side, (el) => el.child(addressBar(local ?? this)).child(list(local ?? this)))
      .when(Boolean(side), (el) => el.child(div().id("ft-both").relative().flex().flex_row().flex_1().min_h(0).gap(GAP)
        .on_window_mouse_move((e, cx) => this.dragging(e, cx, zoom))
        .on_window_mouse_up("left", (_e, cx) => this.released(false, cx))
        .on_window_mouse_up("right", (_e, cx) => this.released(true, cx))
        .children(this.both.map((pane, i) => v_flex().id(i ? "ft-pane-right" : "ft-pane-left").w(wide).h_full().flex_none().min_h(0).gap(6)
          .on_mouse_down("back", (_e, cx) => { cx.stop_propagation(); this.step("back", cx, pane); })
          .on_mouse_down("forward", (_e, cx) => { cx.stop_propagation(); this.step("forward", cx, pane); })
          .when(true, (el) => dropped(el, pane))
          .child(chooser(pane, i))
          .child(addressBar(pane)).child(list(pane))))
        .when(Boolean(drag), (el) => el.child(v_flex().absolute().left(Math.max(0, Math.min(drag.x + 14, inner - 220))).top(Math.max(0, Math.min(drag.y + 10, drag.height - 58))).w(220).px(10).py(7).gap(2).rounded(8).border_1()
          .border_color(drag.over && drag.over !== drag.pane ? t.accent : t.border).bg(t.popover).shadow_lg()
          .child(div().truncate().font_medium().child(drag.names.length > 1 ? plural(drag.names.length) : drag.names[0]))
          .child(div().truncate().text_size(12).text_color(t.muted).child(drag.over && drag.over !== drag.pane ? `${drag.right ? "Copy or move" : "Copy"} to ${this.opposite(drag.pane)}` : `Drop on the other side to copy${drag.right ? " or move" : ""}`))))))
      .when(this.rows.length > 0 && !local, (el) => el.child(hold(v_flex().id("ft-rows")).flex_none().h(Math.min(110, this.rows.length * 22)).gap(3).overflow_y_scrollbar()
        .children(this.rows.map((r, i) => h_flex().id(`row-${i}`).flex_none().gap(8)
          .child(div().flex_1().min_w(0).truncate().child(r.name))
          .child(div().max_w(narrow ? 160 : 320).truncate().text_color(r.state === "failed" ? t.ansi1 : r.state === "done" ? t.ansi2 : t.muted)
            .child(r.error ?? (r.warning ? "done, but see below" : label[r.state]) ?? (r.percent === undefined ? "copying…" : `${r.percent}%`)))))))
      .when(Boolean(question), (el) => el.child(v_flex().flex_none().gap(8).p(10).rounded(9).border_1().border_color(question.input ? t.border : t.blocked)
        .child(div().child(question.text))
        .when(Boolean(question.input), (el) => el.child(hold(div().id("ft-name")).child(Input.new(question.input).h(34).px(10).rounded(8).border_1().border_color(t.accent).bg(t.background).text_color(t.foreground))))
        .child(h_flex().flex_wrap().gap(8).justify_end()
          .children(question.options.map(([id, label, answer, primary, danger]) => button(id, label, true, Boolean(primary), () => {
            // Not with the second click of the one that asked.
            if (!danger || Date.now() - question.since > 700) question.answer(answer);
          }).when(Boolean(danger), (el) => el.bg(`${t.ansi1}1f`).border_color(t.ansi1).text_color(t.ansi1)))))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.ansi2).child(this.note)))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_color(t.ansi1).child(this.error)))
      .when(Boolean(progress), (el) => el.child(v_flex().id("ft-progress").flex_none().gap(6)
        .child(h_flex().gap(8)
          .child(div().flex_1().min_w(0).truncate().child(progress.text))
          .child(div().flex_none().text_color(t.muted).child(progress.detail ?? "")))
        .child(div().w(inner).h(8).rounded(4).bg(t.hover)
          .child(div().h(8).w(Math.max(8, inner * progress.share)).rounded(4).bg(t.accent)))))
      .when(narrow && Boolean(this.busy), (el) => el.child(div().flex_none().text_color(t.dim).child(this.busy)))
      .child(h_flex().flex_none().items_center().gap(8).when(narrow, (el) => el.flex_wrap().justify_end())
        .when(!narrow, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(local ? (local.kind === "files" ? "Click what to send, double-click opens a folder" : "Double-click opens a folder, Save here saves in the one shown") : question ? "" : this.busy ?? (this.job ? "" : this.folder ? side ? "Drag to the other side to copy, with the right button to copy or move" : "Double-click opens a folder or a file with a colored icon, right-click for more" : ""))))
        .when(Boolean(this.job), (el) => el.child(button("ft-stop", "Stop", true, false, (cx) => this.stop(cx))))
        .when(Boolean(local), (el) => el
          .child(button("ft-back", "Cancel", true, false, () => local.resolve(null)))
          .child(button("ft-pick", local.kind === "folder" ? "Save here" : `Send ${local.selected.size || ""}`.trim(), local.kind === "folder" || local.selected.size > 0, true, () => this.finishLocal())))
        // From one side to the other, without asking where to.
        .when(!this.job && Boolean(side), (el) => el
          .children(this.both.map((pane, i) => button(i ? "ft-to-left" : "ft-to-right", `${i ? "← " : ""}Copy${pane.selected.size ? ` ${pane.selected.size}` : ""}${i ? "" : " →"}`, idle && pane.selected.size > 0, true, (cx) => this.across([...pane.selected], cx, pane)))))
        .when(!this.job && !local && !side && Boolean(this.on), (el) => el
          // Our own list on Linux takes both; the system's windows only one or the other.
          .children(window()?.platform === "linux"
            ? [button("ft-send", "Send…", idle, false, (cx) => this.pickAndSend(cx))]
            : [button("ft-send", "Send files…", idle, false, (cx) => this.pickAndSend(cx)), button("ft-send-folder", "Send folder…", idle, false, (cx) => this.pickAndSend(cx, "folders"))])
          .child(button("ft-download", this.selected.size ? `Download ${this.selected.size}…` : "Download…", idle && this.selected.size > 0, true, (cx) => this.download(cx))))))
      // A press below the address ends its editing.
      .when(Boolean(address), (el) => el.child(div().id("ft-address-back").absolute().top(addressEnd).left(0).w(size.width).h(size.height - addressEnd)
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.closeAddress(); cx.notify(); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.closeAddress(); cx.notify(); })
        .when(address.items.length > 0, (el) => el.child(hold(v_flex().id("ft-suggestions")).on_mouse_down("right", (_e, cx) => cx.stop_propagation())
          .absolute().top(4).left(pad + (side && address.pane === this.both[1] ? wide + GAP : 0)).w(wide).p(5).rounded(9).border_1().border_color(t.border).bg(t.popover).shadow_lg()
          .children(address.items.map((item, i) => h_flex().id(`ft-suggestion-${i}`).h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
            .when(i === address.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.goTo(item.path, cx))
            .child(icon(item, true))
            .child(div().flex_1().min_w(0).truncate().child(item.name))))
          .child(div().px(8).pt(4).text_size(12).text_color(t.dim).child(`${address.more ? `${address.more} more. ` : ""}Tab completes, Enter opens`))))))
      // Last, so on top. A press beside the menu only closes it.
      .when(Boolean(menu), (el) => el.child(div().id("ft-menu-back").absolute().top(0).left(0).size_full()
        .on_scroll_wheel((_e, cx) => cx.stop_propagation())
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.menu = null; cx.notify(); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu = null; cx.notify(); })
        .child(hold(v_flex().id("ft-menu")).on_mouse_down("right", (_e, cx) => cx.stop_propagation())
          .absolute().left(menu.x).top(menu.y).w(menu.width ?? MENU_WIDTH).rounded(9).border_1().border_color(t.border).bg(t.popover).shadow_lg()
          .h(Math.min(items.length * MENU_ROW + 12, size.height - menu.y - 6))
          // The scrolling is inside: put on the menu itself, it would move the menu.
          .child(v_flex().id("ft-menu-items").size_full().p(5).when(items.length * MENU_ROW + 12 > size.height - menu.y - 6, (el) => el.overflow_y_scrollbar()).children(items.map((item, i) => h_flex().id(`ft-menu-${item[0]}`).h(MENU_ROW).flex_none().px(9).items_center().rounded(6).cursor_pointer()
            .when(i === menu.at, (el) => el.bg(t.selected)).when(item[0] === "delete", (el) => el.text_color(t.ansi1))
            .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.choose(item, cx)).gap(8)
            .child(div().when(Boolean(item[3]), (el) => el.flex_none()).when(!item[3], (el) => el.flex_1().min_w(0)).truncate().child(item[1]))
            .when(Boolean(item[3]), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(item[3])))
            .when(item[4] === true, (el) => el.child(svg("mods/file-transfer/check.svg").size(11).flex_none().text_color(t.accent)))))))));
  }
}
