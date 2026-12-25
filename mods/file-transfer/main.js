// Sends files to, and downloads files from, the machine a terminal runs on.
// Props (all optional): { terminal: "machine/t7", action: "send" }.
// Without a terminal it uses the focused one.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, hc, panes, terminals, focused, pickFiles, pickFolder, props, closeOverlay, theme, window, settings, home, shared, setShared, notify, checking } from "herdr";
import { findMachine, listFolder, whatExists, transfer, cancel, abandon, sweep, allowReplacing, baseName, joinPath, badLocalName, guestPaths, onWindowsDisk, sortEntries, sizeText, dateText, LIST_LIMIT } from "./transfer.js";

const message = (e) => String(e?.message ?? e);
const LAST_FOLDER = "file-transfer.folder", SORT = "file-transfer.sort";
const SORTS = [["name", "Name"], ["modified", "Date"], ["size", "Size"]];
const sorting = () => {
  const saved = shared(SORT);
  return { by: SORTS.some(([by]) => by === saved?.by) ? saved.by : "name", descending: saved?.descending === true };
};
const plural = (n) => `${n} file${n === 1 ? "" : "s"}`;

export default class FileTransfer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.folder = null;       // { path, entries, limited }
    this.selected = new Set();
    this.job = null;          // the running transfer
    this.rows = [];           // its files, kept on screen afterwards
    this.question = null;     // { names, answer } while asking about existing files
    this.busy = "Connecting…";
    this.error = null;
    this.local = null;        // our own picker for this computer, while it shows
    this.note = null;         // where the last files went
    if (checking()) return;
    this.handle.focus();
    // `shown`: another terminal shown in the focused pane for now.
    const f = focused(), terminal = props()?.terminal ?? f?.shown ?? f?.terminal;
    const slash = terminal?.indexOf("/") ?? -1;
    this.on = slash > 0 ? terminal.slice(0, slash) : null;
    const start = panes().find((p) => p.terminal === terminal)?.cwd ?? terminals().find((t) => t.address === terminal)?.cwd ?? null;
    cx.spawn(async (cx) => { await sweep(this.host(cx)).catch(() => {}); });
    cx.spawn(async (cx) => {
      let moved = false;
      try {
        if (!terminal) throw new Error("Focus a terminal first, then open this again.");
        if (!this.on) throw new Error("This terminal runs on this computer, so there is nothing to transfer.");
        this.machine = await findMachine(this.host(cx), this.on);
        try {
          if (!start) throw new Error("Herdr does not know it");
          this.folder = await listFolder(this.host(cx), this.on, start);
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
      if (this.folder && !moved && props()?.action === "send") this.pickAndSend(cx);
    });
  }

  // A `cx` is only good inside the task it was given to, so this is made per task.
  host(cx) {
    // With `wsl` set in the Windows app, exec and hc run in that distribution: then
    // "this computer" is Linux, though the window and its dialogs are Windows'.
    const wsl = settings()?.wsl || null;
    return { exec, hc, sleep: (ms) => cx.sleep(ms), wsl, windows: window()?.platform === "windows" && !wsl };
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

  open(path, cx) {
    this.task(cx, "Opening…", async (cx) => {
      this.folder = await listFolder(this.host(cx), this.on, path);
      this.selected.clear();
    });
  }

  // Resolves with paths, one folder, or null. Linux gets our own list: without a
  // desktop portal (as in WSL) pickFolder answers null, just like a cancel.
  async pick(kind, cx) {
    if (window()?.platform !== "linux")
      return kind === "files" ? pickFiles({ prompt: "Send", multiple: true }) : pickFolder({ prompt: "Save here" });
    const host = this.host(cx);
    const folder = await listFolder(host, null, shared(LAST_FOLDER) ?? home()).catch(() => listFolder(host, null, home()));
    const picked = await new Promise((resolve) => {
      this.local = { kind, folder, chosen: new Set(), resolve };
      cx.notify();
    });
    if (picked) setShared(LAST_FOLDER, this.local.folder.path);
    this.local = null;
    return picked;
  }

  openLocal(path, cx) {
    const local = this.local;
    if (!local || local.loading) return;
    local.loading = true;
    this.error = null;
    cx.spawn(async (cx) => {
      try {
        local.folder = await listFolder(this.host(cx), null, path);
        local.chosen.clear();
      } catch (e) { this.error = message(e); }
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

  pickAndSend(cx) {
    this.task(cx, "Choose files…", async (cx) => {
      const paths = await this.pick("files", cx);
      if (paths?.length) await this.send(paths, cx);
    });
  }

  async send(paths, cx) {
    const host = this.host(cx), folder = this.folder.path;
    // The Windows dialog and drops give Windows paths. (pickFolder converts its own.)
    if (host.wsl) paths = await guestPaths(host, paths);
    const kinds = await whatExists(host, null, paths);
    if (kinds.includes("folder")) throw new Error("Folders are not supported. Pack them first, for example as a .zip or .tar.gz.");
    await this.copy("send", folder, paths.map((from) => {
      const name = baseName(from, host.windows);
      return { name, from, to: joinPath(folder, name, false) };
    }), cx);
  }

  download(cx) {
    this.task(cx, "Choose a folder…", async (cx) => {
      const host = this.host(cx), names = [...this.selected], from = this.folder.path;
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
      if (folder) await this.copy("download", folder, names.map((name) => ({ name, from: joinPath(from, name, false), to: joinPath(folder, name, host.windows) })), cx);
    });
  }

  async copy(direction, folder, files, cx) {
    const host = this.host(cx);
    this.busy = "Checking…";
    cx.notify();
    const kinds = await whatExists(host, direction === "send" ? this.on : null, files.map((f) => f.to));
    const blocked = files.find((_f, i) => kinds[i] === "folder");
    if (blocked) throw new Error(`${blocked.name}: a folder with this name already exists there`);
    const existing = new Set(files.filter((_f, i) => kinds[i] === "file").map((f) => f.to));
    if (existing.size) {
      const answer = await new Promise((resolve) => {
        this.question = { names: files.filter((f) => existing.has(f.to)).map((f) => f.name), answer: resolve };
        cx.notify();
      });
      this.question = null;
      if (answer === "cancel") return;
      if (answer === "skip") files = files.filter((f) => !existing.has(f.to));
      if (!files.length) return;
    }
    files = allowReplacing(files, existing);
    this.rows = files.map((f) => ({ name: f.name, state: "waiting" }));
    this.job = {};
    this.busy = null;
    cx.notify();
    const verb = direction === "send" ? "Sent" : "Downloaded";
    try {
      const results = await transfer(host, this.machine, direction, files, this.job, (i, change) => {
        // A redraw repaints the whole window, so only when something changed.
        const row = this.rows[i];
        if (row.state === change.state && row.percent === change.percent) return;
        Object.assign(row, change);
        cx.notify();
      });
      results.forEach((r, i) => { if (!r.ok) Object.assign(this.rows[i], { state: "failed", error: r.error }); });
      const ok = results.filter((r) => r.ok).length;
      const place = direction === "send" ? `${this.machine.name}: ${folder}` : folder;
      if (ok) this.note = `${verb} ${ok} of ${plural(results.length)} to ${place}`;
      notify({ title: `${verb} ${ok} of ${plural(results.length)}`, body: place, level: ok === results.length ? "success" : "warning" });
      if (direction === "send") {
        this.folder = await listFolder(host, this.on, this.folder.path);
        this.selected.clear();
      }
    } catch (e) {
      for (const row of this.rows) if (row.state !== "done" && row.state !== "failed") Object.assign(row, { state: "failed", error: "not copied" });
      throw e;
    } finally { this.job = null; }
  }

  stop(cx) {
    const job = this.job;
    if (job) cx.spawn(async (cx) => { await cancel(this.host(cx), job); });
  }

  // Closed some other way (app quit, layout switch): stop scp. A temporary
  // .herdr-part-… folder may stay behind; nothing is left under a real name.
  async close(cx) {
    if (this.job) await abandon(this.host(cx), this.job);
  }

  leave(cx) {
    if (this.question) this.question.answer("cancel");
    else if (this.local) this.local.resolve(null);
    else if (this.job) this.error = "A transfer is running. Stop it before closing.";
    else return closeOverlay(props().overlay);
    cx.notify();
  }

  toggle(entry, cx) {
    if (this.local) {
      const { kind, folder, chosen } = this.local;
      if (entry.kind === "d") return this.openLocal(joinPath(folder.path, entry.name, false), cx);
      if (kind === "files" && entry.kind === "f" && !chosen.delete(entry.name)) chosen.add(entry.name);
      return cx.notify();
    }
    if (entry.kind === "d") return this.open(joinPath(this.folder.path, entry.name, false), cx);
    if (entry.kind !== "f") return;
    if (!this.selected.delete(entry.name)) this.selected.add(entry.name);
    cx.notify();
  }

  render(_cx) {
    const t = theme();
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

    const entry = (e) => {
      const on = selected.has(e.name);
      return h_flex().id(`entry-${e.name}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7)
        .when(on, (el) => el.bg(t.selected))
        .when(!usable(e), (el) => el.opacity(0.45))
        .when(usable(e), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(e, cx)))
        .child(div().w(14).flex_none().text_color(t.accent).child(on ? "✓" : ""))
        .child(svg(`mods/file-transfer/${e.kind === "d" ? "folder" : "file"}.svg`).size(16).flex_none().text_color(e.kind === "d" ? t.accent : t.muted))
        .child(div().flex_1().min_w(0).truncate().child(e.name))
        .child(h_flex().w(64).flex_none().justify_end().text_size(12).text_color(t.muted).child(e.kind === "f" && e.size !== null ? sizeText(e.size) : ""))
        .child(h_flex().w(116).flex_none().justify_end().text_size(12).text_color(t.muted).child(e.modified !== null ? dateText(e.modified) : ""));
    };

    const sort = sorting();
    const sortBy = (change, cx) => { setShared(SORT, { ...sort, ...change }); cx.notify(); };
    const small = (id, label, on, onClick) =>
      hold(h_flex().id(id)).h(24).px(9).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
        .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => onClick(cx)).child(label);

    const parent = folder && folder.path !== "/" ? folder.path.replace(/\/[^/]*$/, "") || "/" : null;
    const label = { waiting: "waiting", done: "done", failed: "failed" };

    return v_flex().id("file-transfer").track_focus(this.handle).size_full().min_h(0).p(16).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.leave(cx);
        cx.stop_propagation();
      })
      .on_drop((event, cx) => {
        if (idle && event.paths.length) this.task(cx, "Checking…", (cx) => this.send(event.paths, cx));
      })
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(local ? `This computer: ${local.kind === "files" ? "choose files to send" : "choose where to save"}` : this.on ? `Files on ${this.on}` : "File transfer"))
        .child(button("ft-close", "Close", true, false, (cx) => this.leave(cx))))
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(folder?.path ?? ""))
        .child(button("ft-refresh", "Refresh", idle || Boolean(local), false, (cx) => go(folder.path, cx))))
      .child(h_flex().flex_none().items_center().gap(4)
        .child(div().pr(4).text_size(12).text_color(t.dim).child("Sort by"))
        .children(SORTS.map(([by, label]) => small(`ft-sort-${by}`, label, sort.by === by, (cx) => sortBy({ by }, cx))))
        .child(div().flex_1())
        .child(small("ft-order", sort.descending ? "↓ Descending" : "↑ Ascending", false, (cx) => sortBy({ descending: !sort.descending }, cx))))
      .child(hold(v_flex().id("ft-list")).flex_1().min_h(0).p(6).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_y_scrollbar()
        .when(parent !== null, (el) => el.child(h_flex().id("ft-parent").h(28).flex_none().px(8).gap(8).items_center().rounded(7)
          .accessibility_label("Parent folder").cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => go(parent, cx))
          .child(div().w(14).flex_none())
          .child(svg("mods/file-transfer/folder.svg").size(16).flex_none().text_color(t.accent))
          .child(div().flex_1().child(".."))))
        .children(sortEntries(folder?.entries ?? [], sort.by, sort.descending).map(entry))
        .when(Boolean(folder) && !folder.entries.length, (el) => el.child(div().p(8).text_color(t.dim).child("Empty folder")))
        .when(Boolean(folder?.limited), (el) => el.child(div().p(8).text_color(t.dim).child(`Only the first ${LIST_LIMIT} entries are shown`))))
      .when(this.rows.length > 0, (el) => el.child(hold(v_flex().id("ft-rows")).flex_none().max_h(130).gap(3).overflow_y_scrollbar()
        .children(this.rows.map((r, i) => h_flex().id(`row-${i}`).flex_none().gap(8)
          .child(div().flex_1().min_w(0).truncate().child(r.name))
          .child(div().max_w(320).truncate().text_color(r.state === "failed" ? t.ansi1 : r.state === "done" ? t.ansi2 : t.muted)
            .child(r.error ?? label[r.state] ?? (r.percent === undefined ? "copying…" : `${r.percent}%`)))))))
      .when(Boolean(this.question), (el) => el.child(v_flex().flex_none().gap(8).p(10).rounded(9).border_1().border_color(t.blocked)
        .child(div().child(`Already there: ${this.question.names.slice(0, 5).join(", ")}${this.question.names.length > 5 ? ` and ${this.question.names.length - 5} more` : ""}`))
        .child(h_flex().gap(8).justify_end()
          .child(button("ft-cancel", "Cancel", true, false, () => this.question?.answer("cancel")))
          .child(button("ft-skip", "Skip these", true, false, () => this.question?.answer("skip")))
          .child(button("ft-replace", "Replace", true, true, () => this.question?.answer("replace"))))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.ansi2).child(this.note)))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_color(t.ansi1).child(this.error)))
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(local ? (local.kind === "files" ? "Click files to select them" : "Open the folder to save in") : this.busy ?? (this.job ? "Copying…" : this.folder ? "Click a file to select it, then Download" : "")))
        .when(Boolean(this.job), (el) => el.child(button("ft-stop", "Stop", true, false, (cx) => this.stop(cx))))
        .when(Boolean(local), (el) => el
          .child(button("ft-back", "Cancel", true, false, () => local.resolve(null)))
          .child(button("ft-pick", local.kind === "folder" ? "Save here" : `Send ${local.chosen.size || ""}`.trim(), local.kind === "folder" || local.chosen.size > 0, true, () => this.finishLocal())))
        .when(!this.job && !local, (el) => el
          .child(button("ft-send", "Send files…", idle, false, (cx) => this.pickAndSend(cx)))
          .child(button("ft-download", this.selected.size ? `Download ${this.selected.size}…` : "Download…", idle && this.selected.size > 0, true, (cx) => this.download(cx)))));
  }
}
