// Shows whether the AI agents on the shown terminal's machine know how to reach each other
// through herdr-core, and sets that up. Nothing is changed before a button is pressed.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, settings, checking, shared, setShared } from "herdr";
import { agentsOf, connect, disconnect, isReady, RULE } from "./agents.js";
import { machine, agentsHost, CHANGED } from "./agents-button.js";

const MONO = "Geist Mono";

function about(a) {
  if (a.server === "on") return ["All its terminals share one background server, so Herdr takes them for a single one.", "Messages and helpers then belong to the wrong terminal."];
  if (!a.skill && a.rule !== true) return ["Does not know herdr-core."];
  if (!a.skill) return ["Is told to use herdr-core, but does not have its skill."];
  if (a.rule === false) return ["Knows herdr-core, but is not told to use it when you mention another agent."];
  if (a.server === "ends") return ["Set up, but the old shared server still runs. Close all Codex terminals, then run:", "codex app-server daemon stop"];
  return [a.rule === null ? "Knows herdr-core. If it does not think of it, say: through Herdr." : "Knows herdr-core, and when to use it."];
}

export default class Agents extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.agents = null;
    this.busy = null;
    this.error = null;
    this.note = null;
    if (checking()) return;
    this.handle.focus();
    this.on = machine();
    this.work(cx, "Looking…", async () => {});
  }

  // Does something, then looks again.
  work(cx, busy, action) {
    if (this.busy) return;
    Object.assign(this, { busy, error: null, note: null });
    cx.notify();
    cx.spawn(async (cx) => {
      const failed = (e) => { this.error ??= String(e?.message ?? e); };
      let note = null;
      try { note = await action(); } catch (e) { failed(e); }
      try { this.agents = await agentsOf(agentsHost(), this.on); } catch (e) { failed(e); }
      if (!this.error) this.note = note ?? null;
      this.busy = null;
      cx.notify();
      // Herdr places a window by the size it had when last drawn, and this one has just grown.
      for (let i = 0; i < 2; i++) { await cx.sleep(40); cx.notify(); }
    });
  }

  connect(cx) {
    this.work(cx, "Connecting…", async () => {
      try { await connect(agentsHost(), this.on); } finally { setShared(CHANGED, Date.now()); }
      return "Done. Agents read this when they start, so it holds for those you start from now on.";
    });
  }

  disconnect(cx) {
    this.work(cx, "Removing…", async () => {
      try { await disconnect(agentsHost(), this.on); } finally { setShared(CHANGED, Date.now()); }
      return "The instructions are removed.";
    });
  }

  render(_cx) {
    const t = theme(), { agents } = this, zoom = Number(settings()?.zoom) || 1;
    const view = globalThis.window.viewport_size(), width = Math.min(600, view.width / zoom - 24);
    const idle = !this.busy, missing = agents?.some((a) => !a.skill || a.rule === false || a.server === "on");
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const button = (id, label, enabled, primary, onClick) =>
      hold(h_flex().id(id)).h(32).px(14).flex_none().items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
        .when(!enabled, (el) => el.opacity(0.45)).child(label);
    // Scrolls if Herdr's window is too low for all of it.
    const tall = (agents ?? []).reduce((sum, a) => sum + 36 + 21 * about(a).length, 14) + (agents?.length ? 0 : 36);
    const files = [...new Set((agents ?? []).map((a) => a.ruleFile).filter(Boolean))].map((f) => `~/${f}`).join(", ");
    return v_flex().id("herdr-files-agents-window").track_focus(this.handle).w(width).flex_none().p(16).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        closeOverlay(props().overlay);
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(`AI agents on ${this.on ?? "this computer"}`))
        .child(button("agents-close", "Close", true, false, () => closeOverlay(props().overlay))))
      .child(div().text_color(t.muted).child("Connected agents pass work to each other through Herdr. Tell one “give this to Codex” and it knows how."))
      .when(Boolean(agents), (el) => el.child(hold(v_flex().id("agents-list")).flex_none().h(Math.min(tall, Math.max(120, view.height / zoom - 460))).overflow_y_scrollbar().rounded(9).border_1().border_color(t.border).bg(t.background).p(6)
        .children(agents.map((a, i) => h_flex().id(`agent-${i}`).flex_none().px(8).py(7).gap(10).items_start()
          .child(div().mt(5).size(8).flex_none().rounded(4).bg(isReady(a) ? t.ansi2 : t.ansi3))
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().font_medium().child(a.name))
            .children(about(a).map((line) => div().text_size(12).text_color(t.muted).child(line))))))
        .when(!agents.length, (el) => el.child(div().p(8).text_color(t.dim).child("No Claude Code, Codex, OpenCode, Grok or Hermes here.")))))
      .when(Boolean(files), (el) => el
        .child(div().text_size(12).text_color(t.muted).child(`${missing ? "Connect adds herdr-core's skill where it is missing" : "The agents have herdr-core's skill"}, and these instructions in ${files}:`))
        .child(hold(v_flex().id("agents-rule")).h(130).p(10).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_y_scrollbar().font_family(MONO).text_size(11).text_color(t.muted)
          .children(RULE.replace(/\n +(?=\S)|(?<=[^\n])\n(?=[A-Z"][^\n]*)/g, " ").split("\n").map((l) => div().flex_none().child(l || " ")))))
      .when(Boolean(agents?.some((a) => a.server === "on")), (el) => el.child(div().text_size(12).text_color(t.muted)
        .child("It also turns off Codex's daemon_auto_start, so that each new Codex runs in its own terminal.")))
      .when(Boolean(this.note), (el) => el.child(div().text_color(t.ansi2).child(this.note)))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.ansi1).child(this.error)))
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(this.busy ?? ""))
        .when(Boolean(agents?.some((a) => a.rule)), (el) => el.child(button("agents-remove", "Remove instructions", idle, false, (cx) => this.disconnect(cx))))
        .child(button("agents-again", "Check again", idle, false, (cx) => this.work(cx, "Looking…", async () => {})))
        .when(Boolean(missing), (el) => el.child(button("agents-connect", "Connect", idle, true, (cx) => this.connect(cx)))));
  }
}
