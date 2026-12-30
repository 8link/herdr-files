// The versions of Herdr, herdr-core and herdr-files, and their updates. Herdr updates itself and its core; for
// herdr-files this asks, runs the installer in a terminal in the background, and shows what it says.
// The installer replaces the files of this very mod, and Herdr then loads it anew. So the
// terminal is kept in `shared`, where the new copy finds it and goes on.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { hc, run, props, closeOverlay, theme, window, settings, appHome, readTextFile, shared, setShared, checking, updates } from "herdr";
import { passedOn, keepWindow, gone, closeButton, sizeOf, resizable } from "./dock.js";
import { updateCommand, outcome } from "./update.js";
import { FOUND, HOME, STALE, UPDATING, look, isDue, holdUp, updating, installed, sourceOf, isStale } from "./versions.js";

const RUN = "herdr-files.update", MONO = "Geist Mono";
// As high as what is in it, until it is given another size.
const SIZE = { key: "herdr-files.size.updates", start: { width: 540, height: null }, least: { width: 400, height: 260 } };
const time = (at) => { const d = new Date(at), two = (n) => String(n).padStart(2, "0"); return `${two(d.getHours())}:${two(d.getMinutes())}`; };

export default class Update extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.state = "versions"; // then "ask", "running", and "none", "updated" or "failed"
    this.text = "";        // what the installer printed
    this.version = null;   // the installed one's commit
    this.stale = false;    // whether Herdr's tab bar or sidebar is newer than the copies
    this.source = HOME;
    this.looking = false;
    this.error = null;
    if (checking()) return;
    if (this.moved = passedOn("herdr-files-update", cx)) return;
    keepWindow("herdr-files-update", this, cx);
    this.handle.focus();
    cx.spawn(async (cx) => {
      await this.know();
      cx.notify();
      if (updates().mode !== "off" && isDue(shared(FOUND), this.version, true)) this.look(cx);
    });
    // Herdr tells its own progress only when asked.
    cx.timer.every(500, (cx) => { const now = JSON.stringify([updates(), holdUp(shared)]); if (now !== this.shown) { this.shown = now; cx.notify(); } });
    const terminal = shared(RUN);
    if (terminal) { this.state = "running"; this.follow(cx, terminal, true); }
  }

  // What is installed, and from where.
  async know() {
    this.source = await sourceOf(readTextFile, appHome());
    this.command = updateCommand({ windows: window()?.platform === "windows", wsl: Boolean(settings()?.wsl), home: appHome(), source: this.source });
    this.stale = await isStale(readTextFile, appHome());
    setShared(STALE, this.stale);
    this.version = await installed(readTextFile, appHome());
  }

  // Looks for a newer herdr-files; with `all` for a newer Herdr and core too.
  look(cx, all = false) {
    if (this.looking) return;
    Object.assign(this, { looking: true, error: null });
    cx.notify();
    if (all && !updates().off_because && updates().checks !== false) this.ask("app.check_updates");
    cx.spawn(async (cx) => {
      try { setShared(FOUND, await look(fetch, this.version, this.source)); } catch (e) { this.error = `herdr-files: ${String(e?.message ?? e)}`; }
      this.looking = false;
      cx.notify();
    });
  }

  ask(name) { try { run(name); } catch (e) { this.error = String(e?.message ?? e); } }

  start(cx) {
    if (this.state === "running" || holdUp(shared)) return;
    this.state = "running";
    this.text = "";
    cx.notify();
    // Another window may have started one meanwhile, or be about to.
    if (shared(RUN)) return this.follow(cx, shared(RUN), false);
    const other = updating(shared);
    if (!other) setShared(UPDATING, Date.now());
    cx.spawn(async (cx) => {
      try {
        if (other) {
          for (let i = 0; i < 100 && !shared(RUN) && updating(shared); i++) await cx.sleep(200);
          if (!shared(RUN)) throw new Error("Another window was updating, but its installer is not to be found. Try again in a minute.");
          return this.follow(cx, shared(RUN), false);
        }
        const r = await hc(["run", "--json", "--bg", "--no-notify", "--no-parent", "--", ...this.command.argv]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot start the installer");
        const terminal = JSON.parse(r.stdout).address;
        setShared(RUN, terminal);
        this.follow(cx, terminal, false);
      } catch (e) {
        if (!other) setShared(UPDATING, null);
        this.text = String(e?.message ?? e);
        this.state = "failed";
        cx.notify();
      }
    });
  }

  // `found`: from before this copy was loaded, perhaps long ago.
  follow(cx, terminal, found) {
    // Only its own: another window may have started a new one.
    const over = () => { if (shared(RUN) === terminal) { setShared(RUN, null); setShared(UPDATING, null); } };
    cx.spawn(async (cx) => {
      for (let misses = 0; ; await cx.sleep(300)) {
        const [now, screen] = await Promise.all([hc(["get", "--json", terminal]), hc(["read", "--lines", "200", terminal])]).catch(() => [{ code: 1 }, { code: 1 }]);
        if (now.code !== 0) {
          if (++misses < 5) continue;
          over();
          this.state = found && !this.text ? "versions" : "failed";
          this.text ||= found ? "" : "Lost track of the installer.";
          break;
        }
        misses = 0;
        if (screen.code === 0) this.text = screen.stdout.replace(/\s+$/, "");
        const t = JSON.parse(now.stdout);
        if (t.state === "finished") {
          const old = found && !this.seen && t.finished_ms < Date.now() - 60000;
          this.state = old ? "versions" : outcome(t.exit_code, this.text);
          if (old) this.text = "";
          over();
          await hc(["rm", terminal]).catch(() => {});
          break;
        }
        this.seen = true;
        if (Date.now() - (shared(UPDATING) || 0) > 20000) setShared(UPDATING, Date.now());
        cx.notify();
      }
      await this.know();
      cx.notify();
      if (this.state === "none" || this.state === "updated") this.look(cx);
    });
  }

  // Closing leaves a running installer alone: half an update would be worse.
  leave() { closeOverlay(props().overlay); }
  quit() { this.leave(); }

  // For keepWindow: opened anew, it would no longer tell how the update went.
  get free() { return !this.wait; }
  get wait() { return this.state === "none" || this.state === "updated" || this.state === "failed" ? "Close it first" : null; }
  about() { return {}; }

  // Herdr calls this when the window goes away.
  async close() { gone(this); }

  render(_cx) {
    if (this.moved) return div();
    const t = theme(), { state } = this, { width, height } = sizeOf(this, SIZE), fixed = height !== null;
    // What is between the title and the buttons, and gets the room that is left.
    const middle = (id) => v_flex().id(id).gap(12).when(fixed, (el) => el.flex_1().min_h(0).overflow_y_scrollbar());
    const button = (id, label, primary, onClick) =>
      h_flex().id(id).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).h(32).px(14).flex_none().items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)).child(label);
    // Something between equal signs: the font would draw "--" and "..." as one.
    const apart = (line) => line.replace(/([-.=|&:>])(?=[-.=|&:>])/g, "$1\u200c");
    // As high as its lines, long ones wrapped, but not more than fits.
    const high = (text) => Math.min(220, 24 + 18 * text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.floor((width - 54) / 7))), 0));
    const box = (id, text) => v_flex().id(id).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).flex_none().p(10).rounded(9).border_1().border_color(t.border).bg(t.background)
      .font_family(MONO).text_size(11.5).text_color(t.muted).children(text.split("\n").map((l) => div().line_height("18px").child(apart(l) || " ")));

    if (state === "versions") return this.versions(t, middle, button);
    const held = holdUp(shared);
    const title = { ask: "Update herdr-files", running: "Updating…", none: "You are up to date", updated: "Updated", failed: "The update did not finish" }[state];
    const words = {
      ask: "This gets the newest version of herdr-files: Transfer, Disk, AI agents and the menus. Your settings and files stay as they are.",
      running: "This takes a few seconds. You can close this window; the update goes on.",
      none: "You already have the newest version. Nothing was changed.",
      updated: "The new version is on. If another window of herdr-files is open, close it and open it again.",
      failed: "The installer says why below. You can safely try again.",
    }[state];
    return resizable(v_flex().id("herdr-files-update"), this, SIZE).track_focus(this.handle).p(16).gap(12).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.leave();
        else if (e.key === "enter" && (state === "ask" || state === "failed")) this.start(cx);
        else if (e.key === "enter" && state !== "running") this.leave();
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().when(state === "failed", (el) => el.text_color(t.ansi1)).when(state === "none" || state === "updated", (el) => el.text_color(t.ansi2)).child(title))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(this.version ? `Installed: ${this.version.slice(0, 7)}` : "")))
      .child(middle("update-middle").child(div().flex_none().child(words))
      .when(state === "ask" && Boolean(this.command), (el) => el
        .child(div().text_color(t.muted).child(`This command will run in ${this.command.shell}, on this computer. It downloads the installer from GitHub:`))
        .child(box("update-command", this.command.shown)))
      .when(state === "ask" && Boolean(held), (el) => el.child(div().text_color(t.ansi3).child(held)))
      .when(state !== "ask", (el) => el
        .child(box("update-output", this.text || (state === "running" ? "Starting the installer…" : "(it printed nothing)")).h(fixed ? Math.max(high(this.text || " "), height - 190) : high(this.text || " ")).overflow_y_scrollbar())))
      .child(h_flex().gap(8).justify_end()
        .when(state === "ask", (el) => el.child(button("update-cancel", "Back", false, (cx) => { this.state = "versions"; cx.notify(); })).when(!held, (el) => el.child(button("update-start", "Update", true, (cx) => this.start(cx)))))
        .when(state === "failed", (el) => el.child(button("update-close", "Close", false, () => this.leave())).child(button("update-again", "Try again", true, (cx) => this.start(cx))))
        .when(state === "running" || state === "none" || state === "updated", (el) => el.child(button("update-close", "Close", state !== "running", () => this.leave()))));
  }

  // What is installed, what is newer, and a button for each.
  versions(t, middle, button) {
    const u = updates(), { app, core } = u, found = shared(FOUND), known = found && found.from === this.version ? found : null;
    const small = (id, label, onClick) => button(id, label, true, onClick).h(28).px(11);
    const act = (id, label, name) => small(id, label, (cx) => { this.error = null; this.ask(name); cx.notify(); });
    const row = (name, version, status, isNew, action, more = []) => v_flex().flex_none().p(12).gap(6)
      .child(h_flex().gap(8).items_center().min_h(28)
        .child(div().flex_none().font_medium().child(name)).child(div().flex_none().font_family(MONO).text_size(12).text_color(t.dim).child(version ?? "unknown"))
        .child(div().flex_1())
        .when(isNew, (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.accent)))
        .when(Boolean(action), (el) => el.child(action)))
      .child(div().text_size(12).text_color(t.muted).child(status)).children(more);

    const off = u.off_because ? "Its updates are turned off by HERDR_APP_NO_UPDATE." : null, upToDate = u.checked ? "Up to date." : u.checking ? "Checking…" : u.check_failed ? "The check did not work. Is there an internet connection?" : "Not checked yet.";
    const herdr = off ? [off] : !app.updates ? ["This build does not update itself."]
      : app.ready ? [`${app.ready} is ready. ${u.mode === "auto" ? "It installs when you quit or restart Herdr." : "Restart Herdr to install it."} Your terminals keep running.`, act("up-app-restart", "Restart to update", "app.update"), true]
      : app.downloading ? [app.available ? `Downloading ${app.available}…` : "Downloading…"]
      : app.available ? [app.error ? `The download failed: ${app.error}` : `${app.available} is available.`, act("up-app-get", app.error ? "Try again" : "Download", "app.download_update"), true]
      : [app.error ? `The download failed: ${app.error}` : upToDate];
    const base = off ? [off] : core.managed ? [`Managed by ${core.managed}.${core.ready ? ` ${core.ready} is available there.` : ""}`, null, Boolean(core.ready)]
      : core.updating ? ["Updating… Your terminals keep running."]
      : core.error ? [`The update failed: ${core.error}`, act("up-core-again", "Try again", "app.update_core"), true]
      : core.ready ? [`${core.ready} is available. Your terminals keep running.`, act("up-core", "Update", "app.update_core"), true]
      : u.checks === false ? ["This build does not check for a newer one."] : [upToDate];
    const ahead = known?.ahead ?? 0;
    const changed = "Herdr has a newer tab bar or sidebar than the copies herdr-files uses. Update makes them anew.";
    const own = [this.looking ? "Checking…" : ahead ? `${known.more ? "At least " : ""}${ahead} ${ahead === 1 ? "change" : "changes"} since your version:`
      : this.stale ? changed : known?.ahead === 0 ? "Up to date." : !this.version ? "It was not installed from GitHub, so what is newer is not known. Update gets the version from there." : "What is newer is not known yet.",
      (this.stale || known?.ahead !== 0) && this.command ? small("up-files", "Update", (cx) => { this.state = "ask"; cx.notify(); }) : null, ahead > 0 || this.stale,
      ahead ? [v_flex().gap(3).text_size(12).children(known.changes.slice(0, 6).map((c) => h_flex().gap(7).items_start().child(div().flex_none().text_color(t.dim).child("•")).child(div().flex_1().min_w(0).child(c))))
        .when(ahead > 6, (el) => el.child(div().pl(14).text_color(t.dim).child(`and ${ahead - 6}${known.more ? " or more" : ""} earlier`)))] : []];

    const line = () => div().h(1).flex_none().bg(t.border), busy = this.looking || u.checking;
    const checked = [u.checked && !off ? u.checked * 1000 : 0, known?.at ?? 0].filter(Boolean);
    return resizable(v_flex().id("herdr-files-update"), this, SIZE).track_focus(this.handle).p(16).gap(12).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.leave();
        cx.stop_propagation();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().child("Updates"))
        .child(button("up-check", busy ? "Checking…" : "Check now", false, (cx) => { if (!busy) this.look(cx, true); }))
        .child(closeButton("up-close", () => this.leave()).h(32)))
      .child(middle("up-middle").child(v_flex().flex_none().rounded(9).border_1().border_color(t.border).bg(t.background)
        .child(row("Herdr", app.version, herdr[0], Boolean(herdr[2]), herdr[1])).child(line())
        .child(row("herdr-core", core.version, base[0], Boolean(base[2]), base[1])).child(line())
        .child(row(this.source.repo === HOME.repo && this.source.ref === HOME.ref ? "herdr-files" : `${this.source.repo} (${this.source.ref})`, this.version?.slice(0, 7), own[0], own[2], own[1], own[3]))))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.ansi1).child(this.error)))
      .child(div().text_size(12).text_color(t.dim).child(`${u.mode === "off" ? "Automatic checks are off in Herdr's settings." : "Checked at every start of Herdr and every hour."}${checked.length ? ` Last check at ${time(Math.max(...checked))}.` : ""}`));
  }
}
