// Sends files to, and downloads files from, the machine a terminal runs on.
// For a terminal on this computer it shows this computer's files, with nothing to transfer.
// Props (all optional): { terminal: "machine/t7", action: "send", folder: "/srv", preview: "src/a.js:12", view: "/srv/a.png" }.
// With `preview` or `download`, text that names a file, it only does that with the file, in a small window.
// With `view`, a full path, it is a window that shows this file.
// Without a terminal it uses the focused one. `selected`: names to select in the folder.
// With `docked` it is the copy in Herdr's right panel, which shows the folder of the space that is on.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, EditorState } from "gpui-base";
import { exec, hc, panes, spaces, terminals, focused, pickFiles, pickFolder, props, closeOverlay, openOverlay, theme, window, settings, home, appHome, shared, setShared, notify, checking } from "herdr";
import { findMachine, listFolder, whatExists, transfer, cancel, abandon, sweep, allowReplacing, freePaths, baseName, joinPath, badLocalName, guestPaths, onWindowsDisk, rename, remove, makeFolder, opensAsIs, looksLikeText, previewName, previewFolder, openPreview, openPreviews, dropPreview, addressPath, nameStart, parentOf, pathsIn, firstPath, projectFolder, copyHere, unquoted, whatIs, suggest, sortEntries, sizeText, dateText, LIST_LIMIT } from "./transfer.js";
import { language, look, fileType } from "./view.js";
import { newPast, moved, target, stepped } from "./past.js";
import { renderViewer } from "./viewer.js";
import { inPanel, stayInPanel, goesToPanel, openWindow, hidePanel, measured, ROOM, NARROW, BARE, dockButton, closeButton, refreshButton, titleBar, patience } from "./dock.js";
import { newImageFolder, dropImageFolder, sweepImages } from "./images.js";

const message = (e) => String(e?.message ?? e);
const LAST_FOLDER = "file-transfer.folder", SORT = "file-transfer.sort";
const SORTS = [["name", "Name"], ["modified", "Date"], ["size", "Size"]];
const SIZE = "file-transfer.size", VIEW_SIZE = "file-transfer.view-size", START_SIZE = { width: 760, height: 640 }, LEAST = { width: 460, height: 400 };
const zoom = () => Number(settings()?.zoom) || 1;
// Any size, made to fit in Herdr's window. (`window` here is Herdr's, not the global one.)
const fitting = (size) => {
  const view = globalThis.window.viewport_size();
  const fit = (side) => Math.round(Math.min(Math.max(LEAST[side], Number(size?.[side]) || START_SIZE[side]), view[side] / zoom() - 24));
  return { width: fit("width"), height: fit("height") };
};
const MONO = "Geist Mono";
const MENU_WIDTH = 190, MENU_ROW = 30, SUGGESTIONS = 8;
// Where the address bar ends, from the top of the window.
const ADDRESS_END = 92;
const sorting = () => {
  const saved = shared(SORT);
  return { by: SORTS.some(([by]) => by === saved?.by) ? saved.by : "name", descending: saved?.descending === true };
};
const shorten = (names) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`;
const plural = (n) => `${n} item${n === 1 ? "" : "s"}`;

export default class FileTransfer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.docked = inPanel();
    this.room = ROOM;         // the size of the panel, when docked
    this.sizing = null;       // { edge, from, start, size, centred } while an edge is dragged
    this.reset();
    if (checking()) return;
    this.calm = patience(cx);
    // Tab moves the keyboard to the next field unless something further in has its own use for it.
    cx.bind_keys([{ keystroke: "tab", action: "file_transfer_complete", context: "FileTransferAddress" }]);
    cx.spawn(async () => { await sweepImages(); });
    if (this.docked) return stayInPanel("file-transfer", this, cx);
    if (this.moved = goesToPanel("file-transfer", cx)) return;
    this.handle.focus();
    this.begin(cx, props() ?? {});
  }

  reset() {
    this.folder = null;       // { path, entries, limited }
    this.past = newPast();    // the folders before this one
    this.selected = new Set();
    this.job = null;          // the running transfer
    this.rows = [];           // its files, kept on screen afterwards
    this.question = null;     // { text, input, options, answer } while asking something
    this.menu = null;         // { entry, x, y, at } while a right-click menu shows
    this.address = null;      // { input, items, more, at, last } while the address is edited
    this.busy = "Connecting…";
    this.error = null;
    this.local = null;        // our own picker for this computer, while it shows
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
  about() { return { terminal: this.terminal, folder: this.folder?.path, selected: [...this.selected] }; }

  // Starts, or starts over with something else to show: see the props above.
  begin(cx, about) {
    this.reset();
    cx.notify();
    // `shown`: another terminal shown in the focused pane for now.
    const f = focused(), terminal = about.terminal ?? f?.shown ?? f?.terminal;
    this.terminal = terminal;
    const slash = terminal?.indexOf("/") ?? -1;
    this.on = slash > 0 ? terminal.slice(0, slash) : null;
    if (about.view) return this.show(about.view, cx);
    // Home: where the space's first terminal is now, the folder Herdr names the space after. The
    // folder a space has on record is only where the terminal focused when it was made was, often
    // another project. Empty is the machine's home folder, which is also where relative paths start.
    const tab = panes().find((p) => p.terminal === terminal)?.tab ?? f?.tab;
    const space = spaces().find((s) => s.tabs.some((x) => x.id === tab));
    const machineOf = (address) => (address?.includes("/") ? address.slice(0, address.indexOf("/")) : null);
    const first = space?.tabs.flatMap((x) => panes().filter((p) => p.tab === x.id)).find((p) => p.cwd && p.terminal && machineOf(p.terminal) === this.on);
    this.root = first?.cwd ?? (space?.machine === this.on ? space.folder : "").replace(/^~(?=[\\/]|$)[\\/]*/, "");
    if (first) cx.spawn(async (cx) => {
      this.root = await projectFolder(this.host(cx), this.on, first.cwd);
      cx.notify();
    });
    const start = about.folder ?? panes().find((p) => p.terminal === terminal)?.cwd ?? terminals().find((t) => t.address === terminal)?.cwd ?? null;
    if (terminal && (about.preview || about.download)) return this.useSelected(about.preview ?? about.download, Boolean(about.download), start, cx);
    cx.spawn(async (cx) => { await sweep(this.host(cx)).catch(() => {}); });
    cx.spawn(async (cx) => {
      let moved = false;
      try {
        if (!terminal) throw new Error("Focus a terminal first, then open this again.");
        if (this.on) this.machine = await findMachine(this.host(cx), this.on);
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
  path(name) { return joinPath(this.folder.path, name, this.windows); }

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

  open(path, cx) {
    this.closeAddress();
    this.task(cx, "Opening…", async (cx) => {
      const from = this.folder?.path;
      this.folder = await listFolder(this.host(cx), this.on, path);
      this.selected.clear();
      moved(this.past, from, this.folder.path);
    });
  }

  // The side buttons of a mouse: "back" or "forward".
  step(way, cx) {
    const at = this.local ?? this, { past, folder } = at;
    if (!folder || this.viewing) return;
    const path = target(past, way, parentOf(folder.path, !this.local && this.windows));
    if (this.menu) { this.menu = null; cx.notify(); }
    if (path === null) return;
    const work = async (cx) => {
      let next;
      try { next = await listFolder(this.host(cx), this.local ? null : this.on, path); }
      catch (e) { stepped(past, way, folder.path, null); throw e; }
      stepped(past, way, folder.path, next.path);
      at.folder = next;
      (at.chosen ?? at.selected).clear();
    };
    this.closeAddress();
    if (this.local) this.loadLocal(cx, work);
    else this.task(cx, "Opening…", work);
  }

  editAddress(cx) {
    const folder = this.local?.folder ?? this.folder;
    if (this.address || !folder || (this.local ? this.local.loading : this.busy || this.job || this.question)) return;
    const input = InputState.new({ value: folder.path });
    this.menu = null;
    this.address = { input, items: [], more: 0, at: -1, last: folder.path };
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
    const on = this.local ? null : this.on, folder = (this.local?.folder ?? this.folder).path;
    // While a name is being typed, a space at the end belongs to it.
    const text = /^\s*['"]/.test(typed) ? unquoted(typed) : typed.trimStart(), cut = nameStart(text, this.windows);
    const now = () => this.address === a && a.last === typed;
    const show = (found, cx) => {
      a.items = found.slice(0, SUGGESTIONS).map((e) => ({ ...e, path: text.slice(0, cut) + e.name + (e.kind === "d" ? (this.windows ? "\\" : "/") : "") }));
      a.more = found.length - a.items.length;
      cx.notify();
    };
    if (!text) return show([], cx);
    cx.spawn(async (cx) => {
      // Not for every key of fast typing.
      await cx.sleep(120);
      if (!now()) return;
      const found = await suggest(this.host(cx), on, cut ? addressPath(text.slice(0, cut), folder, this.windows) : folder, text.slice(cut)).catch(() => []);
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
    const a = this.address, local = this.local, on = local ? null : this.on;
    if (local ? local.loading : this.busy) return;
    if (!typed.trim()) { this.closeAddress(); return cx.notify(); }
    const path = addressPath(typed, (local?.folder ?? this.folder).path, this.windows);
    Object.assign(a, { items: [], more: 0, at: -1, last: a.input.value() });
    const find = async (cx) => {
      const host = this.host(cx), what = await whatIs(host, on, path);
      if (what === "none") throw new Error(`${unquoted(typed)}: no such file or folder, or no access to it`);
      if (what === "other") throw new Error(`${unquoted(typed)}: neither a file nor a folder`);
      const cut = nameStart(path, this.windows);
      const folder = await listFolder(host, on, what === "folder" ? path : path.slice(0, cut));
      return { folder, file: what === "file" ? path.slice(cut) : null };
    };
    const closed = () => { if (this.address === a) this.closeAddress(); };
    if (local) return this.loadLocal(cx, async (cx) => {
      const { folder, file } = await find(cx);
      moved(local.past, local.folder.path, folder.path);
      local.folder = folder;
      local.chosen.clear();
      if (file && local.kind === "files") local.chosen.add(file);
      closed();
    });
    this.task(cx, "Opening…", async (cx) => {
      const { folder, file } = await find(cx);
      moved(this.past, this.folder?.path, folder.path);
      this.folder = folder;
      this.selected.clear();
      closed();
      if (!file) return;
      this.selected.add(file);
      await this.showPreview(file, cx);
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
      this.local = { kind, folder, past: newPast(), chosen: new Set(), resolve };
      this.settle(cx);
      cx.notify();
    });
    if (picked) setShared(LAST_FOLDER, this.local.folder.path);
    this.closeAddress();
    this.local = null;
    return picked;
  }

  openLocal(path, cx) {
    this.closeAddress();
    this.loadLocal(cx, async (cx) => {
      const from = this.local.folder.path;
      this.local.folder = await listFolder(this.host(cx), null, path);
      moved(this.local.past, from, this.local.folder.path);
      this.local.chosen.clear();
    });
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
    const { kind, folder, chosen, loading, resolve } = this.local ?? {};
    if (!folder || loading) return;
    if (kind === "folder") resolve(folder.path);
    else if (chosen.size) resolve([...chosen].map((name) => joinPath(folder.path, name, false)));
  }

  pickAndSend(cx, kind = "files") {
    this.task(cx, "Choose what to send…", async (cx) => {
      const paths = await this.pick(kind, cx);
      if (paths?.length) await this.send(paths, cx);
    });
  }

  async send(paths, cx) {
    const host = this.host(cx), folder = this.folder.path;
    // The Windows dialog and drops give Windows paths. (pickFolder converts its own.)
    if (host.wsl) paths = await guestPaths(host, paths);
    const kinds = await whatExists(host, null, paths);
    await this.copy("send", folder, paths.map((from, i) => {
      const name = baseName(from, host.windows);
      if (!name) throw new Error(`${from}: a whole disk cannot be sent`);
      return { name, from, to: joinPath(folder, name, false), folder: kinds[i] === "folder" };
    }), cx);
  }

  // Shows a question below the list; resolves with the chosen option's answer.
  // With an input, Enter answers true. options: [[id, label, answer, primary?]]
  async ask(cx, text, options, input = null) {
    const answer = await new Promise((resolve) => {
      this.question = { text, options, input, answer: resolve };
      this.settle(cx);
      cx.notify();
    });
    this.question = null;
    if (input) this.handle.focus();
    cx.notify();
    return answer;
  }

  async relist(cx) {
    this.folder = await listFolder(this.host(cx), this.on, this.folder.path);
    const there = new Set(this.folder.entries.filter((e) => e.kind !== "o").map((e) => e.name));
    for (const name of this.selected) if (!there.has(name)) this.selected.delete(name);
  }

  // The right-click menu. On a selected file it is about all the selected ones; beside the files, on none.
  menuItems(entry) {
    const create = ["new-folder", "New folder…", (cx) => this.newFolder(cx)];
    if (!entry) return [create];
    const names = this.selected.has(entry.name) ? [...this.selected] : [entry.name], many = names.length > 1;
    return [
      ...(many ? [] : [entry.kind === "d" ? ["open", "Open", (cx) => this.open(this.path(entry.name), cx)] : ["preview", "Preview", (cx) => this.preview(entry, cx)]]),
      ...(this.on ? [["download", many ? `Download ${plural(names.length)}…` : "Download…", (cx) => this.download(cx, names)]] : []),
      ["copy", many ? `Copy ${names.length} paths` : "Copy path", (cx) => this.copyPaths(names, cx)],
      ...(many ? [] : [["rename", "Rename…", (cx) => this.rename(entry, cx)]]),
      create,
      ["delete", many ? `Delete ${plural(names.length)}…` : "Delete…", (cx) => this.remove(names, cx)],
    ];
  }

  // Full paths on the machine, a line each.
  copyPaths(names, cx) {
    const paths = names.map((name) => this.path(name));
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

  rename(entry, cx) {
    this.task(cx, "Renaming…", async (cx) => {
      const input = InputState.new({ value: entry.name }), dot = entry.kind === "f" ? entry.name.lastIndexOf(".") : -1;
      input.set_selected_range({ start: 0, end: dot > 0 ? dot : entry.name.length });
      input.on("submit", () => this.question?.answer(true));
      input.focus();
      const yes = await this.ask(cx, `New name for ${entry.name}`, [["ft-cancel", "Cancel", false], ["ft-yes", "Rename", true, true]], input);
      const name = input.value();
      if (!yes || name === entry.name) return;
      await rename(this.host(cx), this.on, this.folder.path, entry.name, name);
      await this.relist(cx);
    });
  }

  // In the folder shown.
  newFolder(cx) {
    this.task(cx, "Making the folder…", async (cx) => {
      const input = InputState.new({ placeholder: "Folder name" });
      input.on("submit", () => this.question?.answer(true));
      input.focus();
      const yes = await this.ask(cx, `New folder in ${this.folder.path}`, [["ft-cancel", "Cancel", false], ["ft-yes", "Create", true, true]], input);
      const name = input.value();
      if (!yes || !name) return;
      await makeFolder(this.host(cx), this.on, this.folder.path, name);
      await this.relist(cx);
      this.note = `Created ${name}`;
    });
  }

  isFolder(name) { return this.folder.entries.some((e) => e.kind === "d" && e.name === name); }

  remove(names, cx) {
    this.task(cx, "Deleting…", async (cx) => {
      const folders = names.filter((name) => this.isFolder(name)), files = names.filter((name) => !folders.includes(name));
      const what = names.length > 1 ? `${plural(names.length)} (${shorten(names)})${folders.length ? ", with everything in the folders," : ""}` : folders.length ? `the folder ${names[0]} and everything in it` : names[0];
      if (!await this.ask(cx, `Delete ${what} from ${this.on ?? "this computer"}? This cannot be undone.`, [["ft-cancel", "Cancel", false], ["ft-yes", "Delete", true, true]])) return;
      try {
        if (files.length) await remove(this.host(cx), this.on, files.map((name) => this.path(name)), false);
        if (folders.length) await remove(this.host(cx), this.on, folders.map((name) => this.path(name)), true);
      }
      // Some may be gone even if one could not be deleted.
      finally { await this.relist(cx).catch(() => {}); }
    });
  }

  preview(entry, cx) {
    this.task(cx, "Preparing the preview…", (cx) => this.showPreview(entry.name, cx));
  }

  // Herdr places a window by the size it had when last drawn, so one that has just grown
  // from the small one is drawn once more, or it could reach out of the screen.
  settle(cx) {
    if (this.quick) cx.spawn(async (cx) => {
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
        if (found && this.on) this.machine = await findMachine(host, this.on);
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
            const [done] = await this.run("download", [{ name: view.name, from: path, to, replace: false, size: found.size }], cx);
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
  async showPreview(file, cx) {
    this.busy = "Preparing the preview…";
    cx.notify();
    const host = this.host(cx), from = this.path(file);
    if (!opensAsIs(file) && !await looksLikeText(host, this.on, from))
      throw new Error(`${file}: there is no safe preview for this type${this.on ? ". Download it instead" : ""}`);
    const place = await previewFolder(host);
    let opened = false;
    try {
      const name = previewName(file, Boolean(place.windows));
      const to = joinPath(place.folder, name, host.windows);
      if (!this.on) await copyHere(host, from, to);
      else if (!(await this.run("download", [{ name: file, from, to, replace: false }], cx))[0].ok) return;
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
    this.task(cx, "Opening the previews folder…", async (cx) => { this.note = `Opened ${await openPreviews(this.host(cx))}`; });
  }

  download(cx, names = [...this.selected]) {
    this.task(cx, "Choose a folder…", (cx) => this.save(names, cx));
  }

  // Asks where to, and copies there. Resolves with whether all went well, or null if they cancelled.
  async save(names, cx) {
    this.busy = "Choose a folder…";
    cx.notify();
    const host = this.host(cx), from = this.folder.path;
    const folders = new Set(names.filter((name) => this.isFolder(name)));
    // Of folders the size is not known.
    const sizes = new Map(this.folder.entries.filter((e) => e.kind === "f").map((e) => [e.name, e.size]));
    const checkNames = (windows) => {
      for (const name of names) {
        const bad = badLocalName(name, windows);
        if (bad) throw new Error(`${name}: ${bad}`);
      }
    };
    checkNames(host.windows);
    const folder = await this.pick("folder", cx);
    // From WSL too, a Windows drive holds only names Windows can use.
    if (folder && !host.windows && await onWindowsDisk(host, folder)) checkNames(true);
    if (!folder) return null;
    return this.copy("download", folder, names.map((name) => ({ name, from: joinPath(from, name, false), to: joinPath(folder, name, host.windows), folder: folders.has(name), size: sizes.get(name) })), cx);
  }

  // Resolves like `save`.
  async copy(direction, folder, files, cx) {
    const host = this.host(cx);
    this.busy = "Checking…";
    cx.notify();
    const kinds = await whatExists(host, direction === "send" ? this.on : null, files.map((f) => f.to));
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
        const free = await freePaths(host, direction === "send" ? this.on : null, clashes);
        files = files.map((f) => (existing.has(f.to) ? { ...f, to: free[clashes.indexOf(f)] } : f));
        existing.clear();
      }
      if (!files.length) return null;
    }
    const results = await this.run(direction, allowReplacing(files, existing), cx);
    const verb = direction === "send" ? "Sent" : "Downloaded";
    const ok = results.filter((r) => r.ok).length;
    const place = direction === "send" ? `${this.machine.name}: ${folder}` : folder;
    const warned = results.findIndex((r) => r.warning);
    if (warned >= 0) this.error = `${files[warned].name}: not everything could be copied (${results[warned].warning})`;
    if (ok) this.note = `${verb} ${ok} of ${plural(results.length)} to ${place}`;
    notify({ title: `${verb} ${ok} of ${plural(results.length)}`, body: place, level: ok === results.length ? "success" : "warning" });
    if (direction === "send") {
      this.folder = await listFolder(host, this.on, this.folder.path);
      this.selected.clear();
    }
    return ok === results.length && warned < 0;
  }

  // Copies the files, showing them and their progress.
  async run(direction, files, cx) {
    // The installer replaces this window's code, which would cut the copying short.
    if (Math.abs(Date.now() - (shared("herdr-files.updating") || 0)) < 60000) throw new Error("herdr-files is being updated. Try again in a minute.");
    this.rows = files.map((f) => ({ name: f.name, size: f.size, state: "waiting" }));
    this.job = { verb: direction === "send" ? "Sending" : "Downloading" };
    this.busy = null;
    cx.notify();
    // The Updates window waits for this: an update loads this window anew.
    const { job } = this;
    // Left to run out at the end: another window may be copying too.
    setShared("herdr-files.busy-transfer", Date.now());
    cx.spawn(async (cx) => { while (await cx.sleep(1000), this.job === job) setShared("herdr-files.busy-transfer", Date.now()); });
    try {
      if (this.on) this.machine ??= await findMachine(this.host(cx), this.on);
      const results = await transfer(this.host(cx), this.machine, direction, files, this.job, (i, change) => {
        // A redraw repaints the whole window, so only when something changed.
        const row = this.rows[i];
        if (row.state === change.state && row.percent === change.percent && row.speed === change.speed && row.left === change.left) return;
        Object.assign(row, { speed: undefined, left: undefined }, change);
        cx.notify();
      });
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
    const part = (r) => (r.state === "done" || r.state === "failed" || r.state === "unpacking" ? 1 : (r.percent ?? 0) / 100);
    const share = rows.reduce((sum, r) => sum + weight(r) * part(r), 0) / rows.reduce((sum, r) => sum + weight(r), 0);
    const at = rows.findIndex((r) => r.state === "packing" || r.state === "copying" || r.state === "unpacking"), row = rows[at];
    if (!row) return { share, text: `${this.job.verb}…` };
    const doing = { packing: "Packing", copying: this.job.verb, unpacking: "Unpacking" }[row.state];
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
    const view = this.viewing;
    this.viewing = null;
    if (this.job) await abandon(this.host(cx), this.job);
    await this.forget(view);
  }

  // `close`: with the button and not Esc, which leaves the panel where it is.
  leave(cx, close = false) {
    if (this.quick && this.job) { this.quick.stopped = true; this.stop(cx); }
    // An image still on its way: closed once the copying has cleaned up, see `show`.
    else if (this.viewing?.folder && !this.viewing.source && this.job) { this.viewing.stopped = true; this.stop(cx); }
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

  get sizeKey() { return this.viewing ? VIEW_SIZE : SIZE; }

  // Herdr's windows have no resizing of their own, but are as big as what is in them.
  resize(e, cx) {
    const s = this.sizing;
    if (!s) return;
    if (e.pressed_button !== "left") return this.endResize(cx);
    const view = globalThis.window.viewport_size();
    // Until it is moved, Herdr keeps the window centred: then both sides grow, so the
    // edge follows the pointer only at twice the pace.
    s.centred ??= {
      width: Math.abs(e.bounds.x + e.bounds.width / 2 - view.width / 2) < 2,
      height: Math.abs(e.bounds.y + e.bounds.height / 2 - view.height / 2) < 2,
    };
    const grown = (side, moved) => s.start[side] + moved / zoom() * (s.centred[side] ? 2 : 1);
    const size = fitting({
      width: s.edge === "bottom" ? s.start.width : grown("width", e.position.x - s.from.x),
      height: s.edge === "right" ? s.start.height : grown("height", e.position.y - s.from.y),
    });
    if (size.width === s.size.width && size.height === s.size.height) return;
    s.size = size;
    cx.notify();
  }

  endResize(cx) {
    const s = this.sizing;
    if (!s) return;
    this.sizing = null;
    if (s.size !== s.start) setShared(this.sizeKey, s.size);
    cx.notify();
  }

  // A click selects. A double-click opens a folder, and shows a file in a window of its own.
  click(entry, click, cx) {
    const select = Boolean(click?.modifiers?.control || click?.modifiers?.platform), again = (click?.click_count ?? 1) > 1 && !select;
    if (!again) {
      this.clicked = entry;
      return this.toggle(entry, cx);
    }
    // After a folder has opened, a further click may land on what is in it.
    if (this.clicked !== entry) return;
    this.toggle(entry, cx);
    if (click.click_count !== 2) return;
    if (entry.kind === "d") return this.local ? this.openLocal(joinPath(this.local.folder.path, entry.name, false), cx) : this.open(this.path(entry.name), cx);
    if (this.local) return;
    openOverlay({ mod: "file-transfer", kind: "window", key: "herdr-files-view", props: { terminal: this.terminal, view: this.path(entry.name) } });
  }

  // Selects an entry, or no longer.
  toggle(entry, cx) {
    if (this.local) {
      const { kind, chosen } = this.local;
      if (kind === "files" && entry.kind !== "o" && !chosen.delete(entry.name)) chosen.add(entry.name);
      return cx.notify();
    }
    if (entry.kind === "o") return;
    if (!this.selected.delete(entry.name)) this.selected.add(entry.name);
    cx.notify();
  }

  render(_cx) {
    if (this.moved) return div();
    const t = theme(), { docked } = this, size = docked ? this.room : this.sizing ? this.sizing.size : fitting(shared(this.sizeKey));
    // In the panel there may be little room.
    const narrow = docked && size.width < NARROW, bare = docked && size.width < BARE, pad = docked ? 12 : 16;
    const grip = (edge) => div().id(`ft-size-${edge}`).absolute().on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      this.sizing = { edge, from: e.position, start: size, size, centred: null };
      cx.notify();
    });
    const idle = !this.busy && !this.job && !this.question && Boolean(this.folder);
    // A press that reaches the window drags it, so controls stop theirs.
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const button = (id, label, enabled, primary, onClick) =>
      hold(h_flex().id(id)).h(32).px(14).flex_none().items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
        .when(!enabled, (el) => el.opacity(0.45))
        .child(label);

    const local = this.local, folder = local?.folder ?? this.folder, selected = local?.chosen ?? this.selected;
    const go = (path, cx) => (local ? this.openLocal(path, cx) : this.open(path, cx));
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
    const hint = (e) => {
      const { label, opens } = fileType(e.name, e.size);
      return `${label}: ${{ here: "double-click to see it here", app: "Preview in the right-click menu opens it in your app", maybe: "a double-click shows it if it is text", no: `there is no viewer or preview for it${this.on ? ", download it" : ""}` }[opens]}`;
    };

    const entry = (e) => {
      const on = selected.has(e.name);
      return h_flex().id(`entry-${e.name}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
        .when(on, (el) => el.bg(t.selected))
        .when(this.menu?.entry?.name === e.name, (el) => el.bg(t.hover))
        // The window's own handler, called next, knows where in it that is.
        .when(idle && !local && usable(e), (el) => el.on_mouse_down("right", () => { this.menu = { entry: e, x: 0, y: 0, at: -1 }; }))
        .when(!usable(e), (el) => el.opacity(0.45))
        .when(usable(e) && !this.menu, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
        .when(usable(e), (el) => el.on_click((click, cx) => this.click(e, click, cx)))
        // Wider than it looks, so that it is easy to hit.
        .child(h_flex().id(`pick-${e.name}`).w(24).h(28).ml(-4).flex_none().items_center().justify_center()
          .when(usable(e) && local?.kind !== "folder", (el) => el.on_click((_e, cx) => { cx.stop_propagation(); this.toggle(e, cx); })
            .child(h_flex().size(14).items_center().justify_center().rounded(4).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
              .when(on, (el) => el.child(svg("mods/file-transfer/check.svg").size(10).text_color(t.background))))))
        .child(div().id(`icon-${e.name}`).flex_none().when(e.kind === "f" && !local, (el) => el.tooltip(hint(e))).child(icon(e, Boolean(local))))
        .child(div().flex_1().min_w(0).truncate().child(e.name))
        // "B" gets the width of "KB", so that the units are below each other too.
        .child(figures(72, e.kind === "f" && e.size !== null ? sizeText(e.size).replace(/ B$/, " B\u00a0") : ""))
        .when(!narrow, (el) => el.child(figures(118, e.modified !== null ? dateText(e.modified) : "")));
    };

    const sort = sorting();
    const sortBy = (change, cx) => { setShared(SORT, { ...sort, ...change }); cx.notify(); };
    const small = (id, label, on, onClick) =>
      hold(h_flex().id(id)).h(24).px(9).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
        .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => onClick(cx)).child(label);

    const parent = folder ? parentOf(folder.path, this.windows) : null;
    const address = this.address, editable = local ? !local.loading : idle;
    const question = this.question, menu = idle ? this.menu : null, items = menu ? this.menuItems(menu.entry) : [];
    const label = { waiting: "waiting", packing: "packing…", unpacking: "unpacking…", done: "done", failed: "failed" };
    const progress = this.job ? this.progress() : null;

    // Our own list of folders and questions need the whole window.
    if (this.quick && !local && !question) {
      const { name, missing, from, download } = this.quick, width = Math.min(420, size.width);
      return v_flex().id("file-transfer-preview").track_focus(this.handle).w(width).flex_none().p(16).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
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

    const grips = (el) => docked ? measured(el, this) : el.w(size.width).h(size.height).flex_none().bg(t.popover)
      .on_window_mouse_move((e, cx) => {
        if (this.sizing) return this.resize(e, cx);
        // Herdr's own window may have changed size, which redraws nothing here.
        const now = fitting(shared(this.sizeKey));
        if (now.width !== size.width || now.height !== size.height) cx.notify();
      })
      .when(Boolean(this.sizing), (el) => el.on_window_mouse_up("left", (_e, cx) => this.endResize(cx)))
      .child(grip("right").top(0).right(0).w(6).h(size.height).cursor_ew_resize())
      .child(grip("bottom").left(0).bottom(0).h(6).w(size.width).cursor_ns_resize())
      .child(grip("corner").right(0).bottom(0).size(16).cursor_nwse_resize()
        .child(div().absolute().right(4).bottom(4).size(7).border_r_2().border_b_2().border_color(t.dim)));

    if (this.viewing && !local && !question) return grips(renderViewer(this, { t, size, button, hold, progress }));

    return grips(v_flex().id("file-transfer").track_focus(this.handle).relative().p(pad).gap(10).text_size(13).text_color(t.foreground)
      .on_mouse_down("right", (e, cx) => {
        if (!this.menu || !e.local_position || !e.bounds) return;
        cx.stop_propagation();
        this.handle.focus();
        const height = this.menuItems(this.menu.entry).length * MENU_ROW + 12, z = zoom();
        this.menu.x = Math.max(0, Math.min(e.local_position.x / z, e.bounds.width / z - MENU_WIDTH - 6));
        this.menu.y = Math.max(0, Math.min(e.local_position.y / z, e.bounds.height / z - height - 6));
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
      .on_drop((event, cx) => {
        if (!idle || !this.on || !event.paths.length) return;
        this.closeAddress();
        this.task(cx, "Checking…", (cx) => this.send(event.paths, cx));
      })
      .child(titleBar(h_flex().id("ft-title"), "file-transfer", () => this.about(), this.wait).flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(docked ? 14 : 15).font_semibold().child(local ? `${narrow ? "C" : "This computer: c"}hoose ${local.kind === "files" ? "what to send" : "where to save"}` : `Files on ${this.on ?? "this computer"}`))
        .children([dockButton("file-transfer", () => this.about(), this.wait, bare), closeButton("ft-close", (cx) => this.leave(cx, true), bare)].filter(Boolean)))
      .child(h_flex().flex_none().items_center().gap(8)
        .child(h_flex().flex_1().min_w(0).h(34).items_center().rounded(8).border_1().border_color(address ? t.accent : t.input).bg(t.background).overflow_hidden()
          .child(hold(h_flex().id("ft-home")).h_full().px(11).gap(7).flex_none().items_center().border_r_1().border_color(t.input).bg(t.raised)
            .tooltip(local ? "Your home folder" : `Workspace folder${this.root ? `: ${this.root}` : ""}`)
            .when(idle || Boolean(local), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => go(local ? home() : this.root || null, cx)))
            .when(!idle && !local, (el) => el.opacity(0.45))
            .child(svg("mods/file-transfer/home.svg").size(15).flex_none().text_color(t.accent)).when(!narrow, (el) => el.child("Home")))
          // The end of a long path says more than its start.
          .child(address
            ? hold(div().id("ft-address-edit")).key_context("FileTransferAddress").on_action("file_transfer_complete", (_e, cx) => this.complete(cx)).flex_1().min_w(0).child(Input.new(address.input).h(32).px(11).text_size(14).text_color(t.foreground))
            : hold(div().id("ft-address")).accessibility_label("Address").flex_1().min_w(0).px(11).truncate().text_ellipsis_start().text_size(14).font_medium()
              .when(editable, (el) => el.cursor_text().tooltip("Click to type or paste a path").on_click((_e, cx) => this.editAddress(cx)))
              .child(folder?.path ?? "")))
        .child(refreshButton("ft-refresh", idle || Boolean(local), (cx) => go(folder.path, cx), narrow).h(34)))
      .child(h_flex().flex_none().items_center().gap(4)
        .when(!narrow, (el) => el.child(div().pr(4).text_size(12).text_color(t.dim).child("Sort by")))
        .children(SORTS.map(([by, label]) => small(`ft-sort-${by}`, label, sort.by === by, (cx) => sortBy({ by }, cx))))
        .child(div().flex_1())
        .when(!local, (el) => el.child(small("ft-previews", narrow ? "Previews" : "Previews folder", false, (cx) => this.previews(cx))))
        .child(small("ft-order", `${sort.descending ? "↓" : "↑"}${narrow ? "" : sort.descending ? " Descending" : " Ascending"}`, false, (cx) => sortBy({ descending: !sort.descending }, cx))))
      .child(hold(v_flex().id("ft-list")).flex_1().min_h(0).p(6).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_y_scrollbar()
        // After an entry's own handler, so only where there is none.
        .when(idle && !local, (el) => el.on_mouse_down("right", () => { this.menu ??= { entry: null, x: 0, y: 0, at: -1 }; }))
        .when(parent !== null, (el) => el.child(h_flex().id("ft-parent").h(28).flex_none().px(8).gap(8).items_center().rounded(7)
          .accessibility_label("Parent folder").cursor_pointer().hover((s) => s.bg(t.hover)).on_click((click, cx) => { if (click?.click_count === 2) go(parent, cx); })
          .child(div().w(20).flex_none())
          .child(svg("mods/file-transfer/folder.svg").size(16).flex_none().text_color(t.accent))
          .child(div().flex_1().child(".."))))
        .children(sortEntries(folder?.entries ?? [], sort.by, sort.descending).map(entry))
        .when(Boolean(folder) && !folder.entries.length, (el) => el.child(div().p(8).text_color(t.dim).child("Empty folder")))
        .when(Boolean(folder?.limited), (el) => el.child(div().p(8).text_color(t.dim).child(`Only the first ${LIST_LIMIT} entries are shown`))))
      .when(this.rows.length > 0 && !local, (el) => el.child(hold(v_flex().id("ft-rows")).flex_none().h(Math.min(110, this.rows.length * 22)).gap(3).overflow_y_scrollbar()
        .children(this.rows.map((r, i) => h_flex().id(`row-${i}`).flex_none().gap(8)
          .child(div().flex_1().min_w(0).truncate().child(r.name))
          .child(div().max_w(narrow ? 160 : 320).truncate().text_color(r.state === "failed" ? t.ansi1 : r.state === "done" ? t.ansi2 : t.muted)
            .child(r.error ?? (r.warning ? "done, but not everything" : label[r.state]) ?? (r.percent === undefined ? "copying…" : `${r.percent}%`)))))))
      .when(Boolean(question), (el) => el.child(v_flex().flex_none().gap(8).p(10).rounded(9).border_1().border_color(question.input ? t.border : t.blocked)
        .child(div().child(question.text))
        .when(Boolean(question.input), (el) => el.child(hold(div().id("ft-name")).child(Input.new(question.input).h(34).px(10).rounded(8).border_1().border_color(t.accent).bg(t.background).text_color(t.foreground))))
        .child(h_flex().flex_wrap().gap(8).justify_end()
          .children(question.options.map(([id, label, answer, primary]) => button(id, label, true, Boolean(primary), () => question.answer(answer)))))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.ansi2).child(this.note)))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_color(t.ansi1).child(this.error)))
      .when(Boolean(progress), (el) => el.child(v_flex().id("ft-progress").flex_none().gap(6)
        .child(h_flex().gap(8)
          .child(div().flex_1().min_w(0).truncate().child(progress.text))
          .child(div().flex_none().text_color(t.muted).child(progress.detail ?? "")))
        .child(div().w(size.width - 2 * pad).h(8).rounded(4).bg(t.hover)
          .child(div().h(8).w(Math.max(8, (size.width - 2 * pad) * progress.share)).rounded(4).bg(t.accent)))))
      .when(narrow && Boolean(this.busy), (el) => el.child(div().flex_none().text_color(t.dim).child(this.busy)))
      .child(h_flex().flex_none().items_center().gap(8).when(narrow, (el) => el.flex_wrap().justify_end())
        .when(!narrow, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(local ? (local.kind === "files" ? "Click what to send, double-click opens a folder" : "Double-click opens a folder, Save here saves in the one shown") : question ? "" : this.busy ?? (this.job ? "" : this.folder ? "Double-click opens a folder or a file with a colored icon, right-click for more" : ""))))
        .when(Boolean(this.job), (el) => el.child(button("ft-stop", "Stop", true, false, (cx) => this.stop(cx))))
        .when(Boolean(local), (el) => el
          .child(button("ft-back", "Cancel", true, false, () => local.resolve(null)))
          .child(button("ft-pick", local.kind === "folder" ? "Save here" : `Send ${local.chosen.size || ""}`.trim(), local.kind === "folder" || local.chosen.size > 0, true, () => this.finishLocal())))
        .when(!this.job && !local && Boolean(this.on), (el) => el
          // Our own list on Linux takes both; the system's windows only one or the other.
          .children(window()?.platform === "linux"
            ? [button("ft-send", "Send…", idle, false, (cx) => this.pickAndSend(cx))]
            : [button("ft-send", "Send files…", idle, false, (cx) => this.pickAndSend(cx)), button("ft-send-folder", "Send folder…", idle, false, (cx) => this.pickAndSend(cx, "folders"))])
          .child(button("ft-download", this.selected.size ? `Download ${this.selected.size}…` : "Download…", idle && this.selected.size > 0, true, (cx) => this.download(cx))))))
      // A press below the address ends its editing.
      .when(Boolean(address), (el) => el.child(div().id("ft-address-back").absolute().top(ADDRESS_END).left(0).w(size.width).h(size.height - ADDRESS_END)
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.closeAddress(); cx.notify(); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.closeAddress(); cx.notify(); })
        .when(address.items.length > 0, (el) => el.child(hold(v_flex().id("ft-suggestions")).on_mouse_down("right", (_e, cx) => cx.stop_propagation())
          .absolute().top(4).left(pad).w(size.width - 2 * pad).p(5).rounded(9).border_1().border_color(t.border).bg(t.popover).shadow_lg()
          .children(address.items.map((item, i) => h_flex().id(`ft-suggestion-${i}`).h(28).px(8).gap(8).items_center().rounded(6).cursor_pointer()
            .when(i === address.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.goTo(item.path, cx))
            .child(icon(item, true))
            .child(div().flex_1().min_w(0).truncate().child(item.name))))
          .child(div().px(8).pt(4).text_size(12).text_color(t.dim).child(`${address.more ? `${address.more} more. ` : ""}Tab completes, Enter opens`))))))
      // Last, so on top. A press beside the menu only closes it.
      .when(Boolean(menu), (el) => el.child(div().id("ft-menu-back").absolute().top(0).left(0).size_full()
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.menu = null; cx.notify(); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu = null; cx.notify(); })
        .child(hold(v_flex().id("ft-menu")).on_mouse_down("right", (_e, cx) => cx.stop_propagation())
          .absolute().left(menu.x).top(menu.y).w(MENU_WIDTH).p(5).rounded(9).border_1().border_color(t.border).bg(t.popover).shadow_lg()
          .children(items.map((item, i) => h_flex().id(`ft-menu-${item[0]}`).h(MENU_ROW).px(9).items_center().rounded(6).cursor_pointer()
            .when(i === menu.at, (el) => el.bg(t.selected)).when(item[0] === "delete", (el) => el.text_color(t.ansi1))
            .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.choose(item, cx)).child(item[1]))))));
  }
}
