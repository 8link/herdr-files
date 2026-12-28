// Asks, runs the installer in a terminal in the background, and shows what it says.
// The installer replaces the files of this very mod, and Herdr then loads it anew. So the
// terminal is kept in `shared`, where the new copy finds it and goes on.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { hc, props, closeOverlay, theme, window, settings, appHome, readTextFile, shared, setShared, checking } from "herdr";
import { updateCommand, outcome } from "./update.js";

const RUN = "herdr-files.update", MONO = "Geist Mono";

export default class Update extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.state = "ask";    // then "running", and "none", "updated" or "failed"
    this.text = "";        // what the installer printed
    this.version = null;
    if (checking()) return;
    this.handle.focus();
    this.command = updateCommand({ windows: window()?.platform === "windows", wsl: Boolean(settings()?.wsl), home: appHome() });
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${appHome()}/mods/file-transfer/version`).catch(() => null);
      this.version = text?.trim().slice(0, 7) || null;
      cx.notify();
    });
    const terminal = shared(RUN);
    if (terminal) { this.state = "running"; this.follow(cx, terminal, true); }
  }

  start(cx) {
    if (this.state === "running") return;
    this.state = "running";
    this.text = "";
    cx.notify();
    // Another window may have started one meanwhile.
    if (shared(RUN)) return this.follow(cx, shared(RUN), false);
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["run", "--json", "--bg", "--no-notify", "--no-parent", "--", ...this.command.argv]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "Cannot start the installer");
        const terminal = JSON.parse(r.stdout).address;
        setShared(RUN, terminal);
        this.follow(cx, terminal, false);
      } catch (e) {
        this.text = String(e?.message ?? e);
        this.state = "failed";
        cx.notify();
      }
    });
  }

  // `found`: from before this copy was loaded, perhaps long ago.
  follow(cx, terminal, found) {
    cx.spawn(async (cx) => {
      for (let misses = 0; ; await cx.sleep(300)) {
        const [now, screen] = await Promise.all([hc(["get", "--json", terminal]), hc(["read", "--lines", "200", terminal])]).catch(() => [{ code: 1 }, { code: 1 }]);
        if (now.code !== 0) {
          if (++misses < 5) continue;
          setShared(RUN, null);
          this.state = found && !this.text ? "ask" : "failed";
          this.text ||= found ? "" : "Lost track of the installer.";
          break;
        }
        misses = 0;
        if (screen.code === 0) this.text = screen.stdout.replace(/\s+$/, "");
        const t = JSON.parse(now.stdout);
        if (t.state === "finished") {
          const old = found && !this.seen && t.finished_ms < Date.now() - 60000;
          this.state = old ? "ask" : outcome(t.exit_code, this.text);
          if (old) this.text = "";
          setShared(RUN, null);
          await hc(["rm", terminal]).catch(() => {});
          break;
        }
        this.seen = true;
        cx.notify();
      }
      const text = await readTextFile(`${appHome()}/mods/file-transfer/version`).catch(() => null);
      this.version = text?.trim().slice(0, 7) || null;
      cx.notify();
    });
  }

  // Closing leaves a running installer alone: half an update would be worse.
  leave() { closeOverlay(props().overlay); }

  render(_cx) {
    const t = theme(), { state } = this, zoom = Number(settings()?.zoom) || 1;
    const width = Math.min(540, globalThis.window.viewport_size().width / zoom - 24);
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

    const title = { ask: "Update herdr-files", running: "Updating…", none: "You are up to date", updated: "Updated", failed: "The update did not finish" }[state];
    const words = {
      ask: "This looks for a newer version of Transfer and Disk, and installs it if there is one. Your settings and files stay as they are.",
      running: "This takes a few seconds. You can close this window; the update goes on.",
      none: "You already have the newest version. Nothing was changed.",
      updated: "The new version is on. If a Transfer or Disk window is open, close it and open it again.",
      failed: "The installer says why below. You can safely try again.",
    }[state];
    return v_flex().id("herdr-files-update").track_focus(this.handle).w(width).flex_none().p(16).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.leave();
        else if (e.key === "enter" && (state === "ask" || state === "failed")) this.start(cx);
        else if (e.key === "enter" && state !== "running") this.leave();
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().when(state === "failed", (el) => el.text_color(t.ansi1)).when(state === "none" || state === "updated", (el) => el.text_color(t.ansi2)).child(title))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(this.version ? `Installed: ${this.version}` : "")))
      .child(div().child(words))
      .when(state === "ask" && Boolean(this.command), (el) => el
        .child(div().text_color(t.muted).child(`This command will run in ${this.command.shell}, on this computer. It downloads the installer from GitHub:`))
        .child(box("update-command", this.command.shown)))
      .when(state !== "ask", (el) => el
        .child(box("update-output", this.text || (state === "running" ? "Starting the installer…" : "(it printed nothing)")).h(high(this.text || " ")).overflow_y_scrollbar()))
      .child(h_flex().gap(8).justify_end()
        .when(state === "ask", (el) => el.child(button("update-cancel", "Cancel", false, () => this.leave())).child(button("update-start", "Update", true, (cx) => this.start(cx))))
        .when(state === "failed", (el) => el.child(button("update-close", "Close", false, () => this.leave())).child(button("update-again", "Try again", true, (cx) => this.start(cx))))
        .when(state === "running" || state === "none" || state === "updated", (el) => el.child(button("update-close", "Close", state !== "running", () => this.leave()))));
  }
}
