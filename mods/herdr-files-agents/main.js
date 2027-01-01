// The AI agents on the shown terminal's machine: which are installed or running, the instructions, skills and
// hooks they start with, how much of their limits is used, and whether they can reach each other through herdr-core. The instructions can be
// edited here. Props (optional): { machine: null for this computer, folder }, for another place than the shown terminal's. Nothing is changed before a button is pressed.
// With `docked` it is the copy in Herdr's right panel, which changes with the shown space.

import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { props, closeOverlay, theme, checking, shared, setShared, focused, terminals } from "herdr";
import { connect, disconnect, isReady, hasRule, save, canSave, RULE } from "./agents.js";
import { inventory, sessionsOf } from "./inventory.js";
import { usageOf, tellsUsage, until, passed, lastDays, countText, again, kept, clock, KEEP } from "./usage.js";
import { machine, agentsHost, CHANGED } from "./agents-button.js";
import { inPanel, stayInPanel, passedOn, keepWindow, gone, hidePanel, panelShows, measured, sizeOf, resizable, ROOM, BARE, dockButton, headButton, closeButton, refreshButton, titleBar, patience } from "./dock.js";

const MONO = "Geist Mono", SIDE = 272;
const SIZE = { key: "herdr-files.size.agents", start: { width: 900, height: 640 }, least: { width: 420, height: 400 } };
// Which agent and tab were shown last.
const VIEW = "herdr-files.agents.view";
// What the agents said last: opening the window again within a minute does not ask again.
const USAGE = new Map(), FRESH = 60000;
// The last answer of each, which outlives Herdr: shown while an agent does not answer.
const LAST = "herdr-files.agents.usage";
function usageFor(key) {
  if (!USAGE.has(key)) {
    const last = shared(LAST)?.[key];
    if (last?.said && Date.now() - last.read < KEEP) USAGE.set(key, { ...last, at: last.read, busy: false, error: null, fails: 0 });
  }
  return USAGE.get(key);
}
// How often an open window asks by itself, in minutes. 0: never.
const EVERY = "herdr-files.agents.every", TIMES = [[0, "Off"], [5, "5 minutes"], [10, "10 minutes"], [30, "30 minutes"], [60, "1 hour"]];
const every = () => { const saved = shared(EVERY); return TIMES.some(([n]) => n === saved) ? saved : 10; };
const GROW = 700;
const message = (e) => String(e?.message ?? e);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// A circle filled clockwise from the top, `part` of 1.
function ring(size, part, color, rest) {
  const at = (to) => { const turn = to * 2 * Math.PI; return [`${(50 + 38 * Math.sin(turn)).toFixed(2)}%`, `${(50 - 38 * Math.cos(turn)).toFixed(2)}%`]; };
  // In halves: an arc that ends where it starts is not drawn.
  const arc = (to) => [Math.min(to, 0.5), to].filter((x, i) => !i || x > 0.5).reduce((path, x) => path.arc_to("38%", "38%", 0, false, true, ...at(x)), PathBuilder.stroke(2.5).move_to(...at(0))).build();
  const draw = (to, color) => globalThis.window.paint_path(arc(to), color).absolute().top(0).left(0).size_full();
  return div().relative().size(size).flex_none().child(draw(1, rest)).when(part > 0.005, (el) => el.child(draw(part, color)));
}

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
    this.docked = inPanel();
    this.room = ROOM;         // the size of the panel, when docked
    this.tab = "instructions";
    this.growing = new Map(); // since when the circles of an agent fill up, by its id
    this.all = false;         // whether what all agents have used is shown instead of one of them
    this.reset();
    if (checking()) return;
    this.calm = patience(cx);
    cx.spawn(async (cx) => { for (let last = null; ; await cx.sleep(5000)) last = this.tick(cx, last); });
    if (this.docked) return stayInPanel("herdr-files-agents", this, cx);
    if (this.moved = passedOn("herdr-files-agents", cx)) return;
    keepWindow("herdr-files-agents", this, cx);
    this.handle.focus();
    this.begin(cx, props() ?? {});
  }

  reset() {
    this.found = null;        // from inventory()
    this.at = null;           // the shown agent's id, or "links" for how they reach each other
    this.file = null;         // the open file: { path, name, old, first, crlf, bom, editor, fixed, dirty, asking, clash }
    this.menu = false;        // whether the choice of how often to ask shows
    this.busy = null;
    this.error = null;
    this.note = null;
  }

  // Fills the circles of these agents once, from nothing.
  grow(cx, ids) {
    const run = !this.growing.size, now = Date.now();
    for (const id of ids) this.growing.set(id, now);
    if (run && this.growing.size) cx.spawn(async (cx) => {
      while (this.growing.size) {
        await cx.sleep(30);
        for (const [id, since] of this.growing) if (Date.now() - since > GROW) this.growing.delete(id);
        cx.notify();
      }
    });
  }

  // Every few seconds: asks again when it is time. Not while the panel is hidden or shows something else.
  tick(cx, last) {
    if (this.moved || !this.found || this.busy || (this.docked && panelShows() !== "herdr-files-agents")) return last;
    const minutes = every(), now = Math.floor(Date.now() / 60000);
    if (minutes) this.ask(cx, minutes * 60000);
    // The time left until a limit resets changes too.
    if (now !== last) cx.notify();
    return now;
  }

  get free() { return !this.busy && !this.file; }
  // Why it can't be docked now, or taken out of the panel: the other copy starts anew.
  get wait() { return this.file?.dirty ? "Save or discard your changes first" : this.busy ? "Wait a moment" : null; }

  about() { return { machine: this.on, folder: this.cwd ?? undefined, at: this.at, tab: this.tab, all: this.all }; }

  // Starts, or starts over with something else to show: see the props above.
  begin(cx, about) {
    this.reset();
    // Opened again, it shows the agent and the tab it did when it was closed.
    if (about.back || (!this.docked && about.machine === undefined && !about.tab)) about = { ...about, ...shared(VIEW) };
    if (about.tab) Object.assign(this, { at: about.at, tab: about.tab, all: about.all === true });
    this.on = about.machine !== undefined ? about.machine : machine();
    // Of another place without a folder, nothing: the shown terminal's would be another project's.
    this.cwd = (about.machine !== undefined ? about.folder : focused()?.cwd) || null;
    this.look(cx);
  }

  keepView() { setShared(VIEW, { at: this.at, tab: this.tab, all: this.all }); }

  look(cx, again = false) { this.work(cx, "Looking…", null, (cx) => this.ask(cx, again ? 0 : FRESH)); }

  // Asks each agent for its limits, all at once, unless it did so less than `age` ago. The window does not wait for it.
  ask(cx, age) {
    let any = false;
    const host = agentsHost(this.calm);
    for (const a of this.found?.agents ?? []) {
      const key = `${this.on ?? ""}|${a.id}`, was = usageFor(key);
      if (!tellsUsage(a.key) || !a.program || (was?.busy && was.by === this) || (was && !was.busy && Date.now() - was.at < again(was.fails, age))) continue;
      // One that is busy for a window closed meanwhile never gets its answer.
      const now = { ...was, by: this, busy: true, at: Date.now() };
      USAGE.set(key, now);
      any = true;
      cx.spawn(async (cx) => {
        try {
          Object.assign(now, { said: await usageOf(host, this.on, a), error: null, fails: 0, read: Date.now() });
          setShared(LAST, { ...Object.fromEntries(Object.entries(shared(LAST) ?? {}).filter(([, l]) => Date.now() - l.read < KEEP)), [key]: kept(now) });
        } catch (e) {
          Object.assign(now, { error: message(e), fails: (was?.fails ?? 0) + 1 });
          if (now.said && Date.now() - now.read > KEEP) now.said = null;
        }
        Object.assign(now, { busy: false, at: Date.now() });
        if (!was?.said) this.grow(cx, [a.id]);
        cx.notify();
      });
    }
    if (any) cx.notify();
  }

  // Does something, or nothing, then looks again. The commands of a window that opens have to start at once: after an
  // `await` Herdr may count them to the window or menu that is closing just then, and stop them with it.
  work(cx, busy, action, then = null) {
    if (this.busy) return;
    Object.assign(this, { busy, error: null, note: null });
    cx.notify();
    cx.spawn(async (cx) => {
      const failed = (e) => { this.error ??= message(e); };
      let note = null;
      try { if (action) note = await action(); } catch (e) { failed(e); }
      try { this.found = await inventory(agentsHost(this.calm), this.on, this.cwd); } catch (e) { failed(e); }
      if (!this.error) this.note = note ?? null;
      this.at ??= this.missing ? "links" : this.found?.agents[0]?.id ?? null;
      this.busy = null;
      cx.notify();
      then?.(cx);
    });
  }

  get linked() { return (this.found?.agents ?? []).map((a) => a.setup && { ...a.setup, id: a.id }).filter(Boolean); }
  get missing() { return this.linked.some((a) => !a.skill || a.rule === false || a.server === "on"); }

  connect(cx) {
    this.work(cx, "Connecting…", async () => {
      try { await connect(agentsHost(this.calm), this.on); } finally { setShared(CHANGED, Date.now()); }
      return "Done. Agents read this when they start, so it holds for those you start from now on.";
    });
  }

  disconnect(cx) {
    this.work(cx, "Removing…", async () => {
      try { await disconnect(agentsHost(this.calm), this.on); } finally { setShared(CHANGED, Date.now()); }
      return "The instructions are removed.";
    });
  }

  // From the home folder where it is in there.
  short(path) {
    const home = this.found?.home;
    if (home && path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`;
    return /^[a-z]:\//i.test(path) ? path.replaceAll("/", "\\") : path;
  }

  // Opens a file on the right. `make`: it isn't there yet. `fixed`: only to look at.
  open(cx, path, { make = false, fixed = false } = {}) {
    if (this.busy) return;
    Object.assign(this, { busy: "Opening…", error: null, note: null });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // The installer replaces this window's code, and what is typed meanwhile would be lost.
        if (!fixed && Math.abs(Date.now() - (shared("herdr-files.updating") || 0)) < 60000) throw new Error("herdr-files is being updated. Try again in a minute.");
        const host = agentsHost(this.calm), text = await host.read(path, { on: this.on });
        if (text === null && !make) throw new Error(`${this.short(path)} is not there any more`);
        const old = text ?? undefined, bom = old?.startsWith("\ufeff") ?? false, crlf = old?.includes("\r\n") ?? false;
        const first = (bom ? old.slice(1) : old ?? "").replaceAll("\r\n", "\n"), long = !canSave(host, this.on, old ?? "");
        const t = theme(), file = { path, name: path.split("/").pop(), old, first, bom, crlf, fixed: fixed || long, long: long && !fixed, dirty: false, asking: false, clash: false };
        file.editor = EditorState.new({ value: first, language: "markdown", readonly: file.fixed, folding: false, soft_wrap: true, line_numbers: false,
          syntax: { heading: t.ansi4, strong: t.foreground, list: t.ansi5, code: t.ansi2, quote: t.dim, link: t.ansi6, keyword: t.ansi5, string: t.ansi2, comment: t.dim } });
        file.editor.on("change", (_e, cx) => {
          const dirty = file.editor.value() !== file.first;
          if (dirty === file.dirty) return;
          file.dirty = dirty;
          cx.notify();
          // The Updates window waits for this: an update loads this window anew.
          // Left to run out at the end: another window may have a file open too.
          if (!dirty) return;
          setShared("herdr-files.busy-agents", Date.now());
          cx.spawn(async (cx) => { while (await cx.sleep(1000), file.dirty && this.file === file) setShared("herdr-files.busy-agents", Date.now()); });
        });
        this.file = file;
        if (!file.fixed) file.editor.focus();
      } catch (e) { this.error = message(e); }
      this.busy = null;
      cx.notify();
    });
  }

  // `over`: also when it was changed by another meanwhile. That version is kept like any other.
  save(cx, over = false) {
    const { file } = this;
    if (this.busy || !file?.dirty || (file.clash && !over)) return;
    Object.assign(this, { busy: "Saving…", error: null, note: null });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const value = file.editor.value(), text = (file.bom ? "\ufeff" : "") + (file.crlf ? value.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n") : value);
        const host = agentsHost(this.calm);
        if (over) file.old = (await host.read(file.path, { on: this.on })) ?? undefined;
        const kept = await save(host, this.on, file.path, file.old, text, true);
        Object.assign(file, { old: text, first: value, dirty: file.editor.value() !== value, asking: false, clash: false });
        setShared(CHANGED, Date.now());
        this.note = `Saved. Agents you start from now on read it.${kept ? ` The version before is in ${this.short(kept.replaceAll("\\", "/").replace(/\/[^/]*$/, ""))}` : ""}`;
        this.found = await inventory(host, this.on, this.cwd);
      } catch (e) {
        file.clash = /changed (meanwhile|outside|while)/.test(message(e));
        if (!file.clash) this.error = message(e);
      }
      this.busy = null;
      cx.notify();
    });
  }

  quit(cx) { this.leave(cx, () => closeOverlay(props().overlay)); }

  // Herdr calls this when the window goes away.
  async close() { gone(this); }

  // Closes the open file, then does `next`. Asks first if that loses something.
  leave(cx, next = null, sure = false) {
    const { file } = this;
    if (this.busy === "Saving…") return;
    if (file?.dirty && !sure) file.asking = next ?? (() => {});
    else {
      file?.editor.release();
      if (file) Object.assign(this, { file: null, error: null, note: null });
      this.handle.focus();
      next?.();
    }
    cx.notify();
  }

  render(_cx) {
    if (this.moved) return div();
    const t = theme(), { found, file, docked } = this, { width, height } = docked ? this.room : sizeOf(this, SIZE), idle = !this.busy;
    // Without room for both beside each other, the list of agents is above the rest.
    const narrow = width < 640, bare = docked && width < BARE, pad = docked ? 12 : 16;
    const sessions = sessionsOf(terminals(), this.on), close = () => (docked ? hidePanel() : closeOverlay(props().overlay));
    const hold = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    const button = (id, label, enabled, primary, onClick) =>
      hold(h_flex().id(id)).h(30).px(12).flex_none().items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
        .when(!enabled, (el) => el.opacity(0.45)).child(label);
    const glyph = (name, size, color) => svg(`mods/herdr-files-agents/${name}.svg`).size(size).flex_none().text_color(color);
    const quiet = (text) => div().text_size(12).text_color(t.muted).child(text);
    // The mark of a program as Herdr shows it: some are one-colored, others pictures.
    const face = (key, size) => {
      const tinted = !["claude", "codex", "antigravity", "amp", "kiro", "kimi"].includes(key), path = `icons/${key}.svg`;
      return tinted ? svg(path).size(size).flex_none().text_color(t.foreground) : image(path).w(size).h(size).flex_none();
    };

    // Those only known from a terminal come last.
    const agents = [...(found?.agents ?? [])], known = new Set(agents.map((a) => a.key));
    if (found) for (const [key, list] of sessions) if (!known.has(key)) agents.push({ id: `session-${key}`, key, name: list[0].name, face: list[0], program: null, setup: null, instructions: null, skills: null, hooks: null, problems: [] });
    // Two settings folders of one agent share its terminals: which uses which is not known.
    const running = (a) => sessions.get(a.key) ?? [];
    const agent = agents.find((a) => a.id === this.at) ?? (this.at === "links" ? null : agents[0] ?? null), links = this.at === "links";
    const go = (id, cx) => this.leave(cx, () => { this.at = id; this.note = this.error = null; this.keepView(); });

    const usage = (a) => usageFor(`${this.on ?? ""}|${a.id}`);
    // An old answer may be from before a reset.
    const over = (l) => Boolean(l.resets) && l.resets < Date.now();
    const alarm = (used, calm) => (used >= 95 ? t.ansi1 : used >= 80 ? t.ansi3 : calm);
    // The limit that is closest to its end.
    const most = (a) => (usage(a)?.said?.limits ?? []).filter((l) => !over(l)).reduce((m, l) => (!m || l.used > m.used ? l : m), null);
    const percent = (l) => `${l.used > 0 && l.used < 1 ? "<1" : Math.floor(l.used)}%`;
    const resets = (l) => (over(l) ? "has reset since then" : l.resets ? `resets ${until(l.resets)}` : l.says ?? "");
    // Another settings folder of the same agent is another account: "Claude Code (~/.claude-two)".
    const named = (a) => /^(.*) \((~\/.*)\)$/.exec(a.name)?.slice(1) ?? [a.name, null];

    const row = (id, on, onClick) => hold(h_flex().id(id)).flex_none().px(8).py(7).gap(9).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover))).on_click((_e, cx) => onClick(cx));
    const badge = (id, name, color, tip, text) => h_flex().id(id).gap(3).flex_none().items_center().tooltip(tip).child(glyph(name, 13, color)).when(Boolean(text), (el) => el.child(div().text_size(11).text_color(color).child(text)));
    const mark = (a, size) => (a.face ? (a.face.icon ? (a.face.tint ? svg(a.face.icon).size(size).flex_none().text_color(t.foreground) : image(a.face.icon).w(size).h(size).flex_none()) : div().size(size).flex_none()) : face(a.key, size));
    const lines = agents.length + (this.linked.length ? 1 : 0);
    const side = hold(v_flex().id("agents-side")).flex_none().gap(2).p(6).overflow_y_scrollbar().border_color(t.border)
      .when(!narrow, (el) => el.w(SIDE).h_full().border_r_1()).when(narrow, (el) => el.w_full().h(Math.min(height * 0.4, 24 + 38 * Math.max(1, lines))).border_b_1())
      .children(agents.map((a) => row(`agent-${a.id}`, !links && agent === a, (cx) => go(a.id, cx))
        .child(mark(a, 20))
        .child(v_flex().flex_1().min_w(0).child(div().truncate().child(named(a)[0])).when(Boolean(named(a)[1]), (el) => el.child(div().truncate().text_size(11).text_color(t.dim).child(named(a)[1]))))
        .when(Boolean(most(a)), (el) => el.child(div().id(`used-${a.id}`).flex_none().text_size(11).text_color(alarm(most(a).used, t.muted)).tooltip(`${most(a).name}: ${percent(most(a))} of the limit used, ${resets(most(a))}`).child(percent(most(a)))))
        .when(running(a).length > 0, (el) => el.child(badge(`running-${a.id}`, "running", t.ansi4, `Running in ${plural(running(a).length, "terminal")} of Herdr`, String(running(a).length))))
        .when(Boolean(a.program), (el) => el.child(badge(`installed-${a.id}`, "installed", t.muted, `Installed: ${this.short(a.program)}`)))
        .when(Boolean(a.setup), (el) => el.child(badge(`linked-${a.id}`, "linked", isReady(a.setup) ? t.ansi2 : t.ansi3, isReady(a.setup) ? "Can reach the other agents through Herdr" : "Not connected to the other agents")))))
      .when(Boolean(found) && !agents.length, (el) => el.child(div().p(8).text_color(t.dim).child("No agents found.")))
      .when(this.linked.length > 0, (el) => el.child(div().my(4).h(1).flex_none().bg(t.border))
        .child(row("agent-links", links, (cx) => go("links", cx)).child(glyph("linked", 18, this.missing ? t.ansi3 : t.ansi2)).child(div().flex_1().min_w(0).truncate().child("Talking to each other"))));

    const scroll = (id) => hold(v_flex().id(id)).flex_1().min_h(0).gap(2).overflow_y_scrollbar();
    const heading = (text) => div().flex_none().px(8).pt(8).pb(4).text_size(11).text_color(t.dim).truncate().child(text);
    const chip = (text, color = t.muted) => div().flex_none().px(6).rounded(5).bg(t.hover).text_size(11).text_color(color).child(text);
    const scopes = [["project", `This project: ${found?.project ? this.short(found.project) : ""}`], ["user", "Every project"], ["system", "Everyone on this machine"]];
    const grouped = (list, draw) => scopes.flatMap(([scope, title]) => {
      const some = list.filter((x) => x.scope === scope);
      return some.length ? [heading(title), ...some.map((x, i) => draw(x, `${scope}-${i}`))] : [];
    });

    // What an agent said about its usage. Long lines have the limits in one line each.
    const said1 = (a, room) => {
      const u = usage(a), since = this.growing.get(a.id), grown = since === undefined ? 1 : 1 - (1 - Math.min(1, (Date.now() - since) / GROW)) ** 3;
      // When it resets: the circle is full by then.
      const reset = (l, i) => {
        const part = over(l) ? null : passed(l);
        return h_flex().gap(7).items_center().text_size(12).text_color(t.muted)
          .when(part !== null, (el) => el.child(div().id(`reset-${a.id}-${i}`).flex_none().tooltip(`${Math.floor(part * 100)}% of the time until the reset has passed`).child(ring(16, part * grown, t.ansi2, t.selected))))
          .child(div().min_w(0).truncate().child(says(l)));
      };
      const long = room >= 560, said = u?.said, bar = (l, w) => div().w(w).h(6).flex_none().rounded(3).overflow_hidden().bg(t.selected).child(div().h(6).rounded(3).w(Math.round(w * Math.min(1, l.used / 100))).bg(alarm(l.used, t.ansi4)));
      const says = (l) => resets(l).replace(/^./, (c) => c.toUpperCase());
      const { tokens } = said ?? {}, days = tokens?.days.length ? lastDays(tokens.days, 30) : [], top = Math.max(1, ...days.map((d) => d.tokens)), sum = (n) => countText(days.slice(-n).reduce((s, d) => s + d.tokens, 0));
      const step = Math.min(18, Math.floor(room / 30));
      return [
        ...(said && u.error ? [h_flex().id(`old-${a.id}`).flex_none().px(8).py(3).text_size(12).text_color(t.ansi3).tooltip(u.error.slice(0, 300)).child(`Last read at ${clock(u.read)}. It does not answer now.`)] : []),
        ...(said?.limits ?? []).map((l, i) => (long
          ? h_flex().id(`limit-${i}`).flex_none().px(8).py(5).gap(12).items_center().child(div().w(130).flex_none().truncate().child(l.name)).child(bar(l, room - 130 - 76 - 256 - 36))
            .child(div().w(76).flex_none().whitespace_nowrap().text_color(alarm(l.used, t.foreground)).child(`${percent(l)} used`)).child(reset(l, i).w(256).flex_none())
          : v_flex().id(`limit-${i}`).flex_none().px(8).py(8).gap(6)
            .child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().child(l.name)).child(div().flex_none().text_color(alarm(l.used, t.foreground)).child(`${percent(l)} used`)))
            .child(bar(l, room)).when(Boolean(resets(l)), (el) => el.child(reset(l, i))))),
        ...(tokens ? [v_flex().id("tokens").flex_none().px(8).py(6).gap(6)
          .child(div().child("Tokens"))
          .child(quiet([...(days.length ? [`Today ${sum(1)}`, `7 days ${sum(7)}`, `30 days ${sum(30)}`] : []), tokens.total !== null ? `in total ${countText(tokens.total)}` : null, tokens.peak !== null ? `most in a day ${countText(tokens.peak)}` : null, tokens.streak > 1 ? `used ${tokens.streak} days in a row` : null].filter(Boolean).join("  ·  ")))
          .when(days.length > 0, (el) => el.child(h_flex().h(44).flex_none().items_end().children(days.map((d) => h_flex().id(`day-${d.date}`).w(step).h(44).flex_none().items_end().tooltip(`${d.date}: ${countText(d.tokens)} tokens`)
            .child(div().w(step - 3).rounded(2).h(d.tokens ? Math.max(2, Math.round((44 * d.tokens) / top)) : 1).bg(d.tokens ? t.ansi4 : t.border))))))] : []),
        ...(said?.more ?? []).map((m, i) => v_flex().id(`more-${i}`).flex_none().px(8).py(m.lines.length ? 6 : 2).gap(3)
          .child(m.lines.length ? div().child(m.title) : quiet(m.title)).children(m.lines.map(quiet))),
      ];
    };
    const tells = (a) => { const s = usage(a)?.said; return Boolean(s && (s.limits.length || s.more.length || s.tokens)); };
    // All agents that say something. The others are left out; why one did not answer is in its own tab.
    const usagePane = () => {
      const some = agents.filter(tells), room = width - 2 * pad - 38, asking = agents.filter((a) => usage(a)?.busy && !tells(a)).map((a) => a.name);
      return scroll("agents-usage-all")
        .children(some.map((a, i) => v_flex().id(`usage-${a.id}`).flex_none().pb(8).when(i > 0, (el) => el.pt(12).border_t_1().border_color(t.border))
          .child(h_flex().flex_none().px(8).pb(4).gap(9).items_center().child(mark(a, 20)).child(div().min_w(0).truncate().font_semibold().child(a.name)).when(Boolean(usage(a).said.plan), (el) => el.child(chip(usage(a).said.plan))))
          .children(said1(a, room))))
        .when(asking.length > 0, (el) => el.child(div().p(8).child(quiet(`Asking ${asking.join(", ")}…`))))
        .when(!some.length && !asking.length, (el) => el.child(div().p(8).child(quiet(this.busy ?? "None of the agents here tells how much is used."))))
        .when(some.length > 0, (el) => el.child(div().px(8).pt(4).child(quiet("Limits are the account's, on all computers together."))));
    };

    const lists = {
      instructions: (a) => scroll("agents-instructions")
        .children(grouped(a.instructions, (f, id) => row(`file-${id}`, false, (cx) => this.open(cx, f.path, { make: f.size === null, fixed: f.only }))
          .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12).text_color(f.size === null ? t.dim : t.foreground).child(f.scope === "project" && f.path.startsWith(`${found.project}/`) ? f.path.slice(found.project.length + 1) : this.short(f.path)))
          .child(quiet(f.size === null ? "not there" : f.size < 1024 ? `${f.size} B` : `${(f.size / 1024).toFixed(1)} KB`))
          .child(chip(f.only ? "View" : f.size === null ? "Create" : "Edit", t.foreground))))
        .when(!found.project, (el) => el.child(div().p(8).child(quiet("Click a terminal that is in a project folder, then open this window, to see that project's files too.")))),
      skills: (a) => scroll("agents-skills").children(grouped(a.skills, (s, id) => row(`skill-${id}`, false, (cx) => this.open(cx, s.path, { fixed: true }))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(h_flex().gap(6).items_center().child(div().min_w(0).truncate().child(s.name)).when(Boolean(s.source), (el) => el.child(chip(s.source))))
            .when(Boolean(s.description), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(s.description.slice(0, 200)))))))
        .when(!a.skills.length, (el) => el.child(div().p(8).child(quiet("No skills besides those that come with it.")))),
      hooks: (a) => scroll("agents-hooks").children(grouped(a.hooks, (h, id) => v_flex().id(`hook-${id}`).flex_none().px(8).py(6).gap(3)
          .child(h_flex().gap(6).items_center().child(div().flex_none().child(h.event)).when(Boolean(h.matcher), (el) => el.child(div().min_w(0).truncate().font_family(MONO).text_size(11).text_color(t.muted).child(h.matcher)))
            .when(Boolean(h.source), (el) => el.child(chip(h.source))).when(h.off, (el) => el.child(chip("turned off", t.ansi3))))
          .child(div().font_family(MONO).text_size(12).child(h.run.slice(0, 600)))
          .child(div().truncate().text_size(11).text_color(t.dim).child(this.short(h.path)))))
        .when(!a.hooks.length, (el) => el.child(div().p(8).child(quiet(a.extensions ? "No extensions. They are code that adds tools and commands to it, or runs by itself." : "No hooks. They are commands an agent runs by itself, for example when it starts."))))
        .children(a.problems.map((p) => div().px(8).py(4).text_size(12).text_color(t.ansi3).child(this.short(p)))),
      usage: (a) => {
        const u = usage(a), said = u?.said, room = narrow ? width - 2 * pad - 34 : width - SIDE - 2 * pad - 34;
        return scroll("agents-usage")
          .children(said1(a, room))
          .when(Boolean(said) && !tells(a), (el) => el.child(div().p(8).child(quiet("It reports no limits for this account."))))
          .when(Boolean(u?.error) && !(u.busy && !said), (el) => el.child(div().px(8).py(4).text_color(t.ansi3).child(`Its limits could not be read: ${u.error}`)))
          .when(!a.program, (el) => el.child(div().p(8).child(quiet("Its command was not found here, so it cannot be asked."))))
          .when(Boolean(u?.busy), (el) => el.child(div().p(8).child(quiet("Asking…"))))
          .when(Boolean(said) && !u.busy, (el) => el.child(div().px(8).pt(6).child(quiet([said.plan ? `Plan: ${said.plan}` : null, "The limits are the account's, on all computers together."].filter(Boolean).join("  ·  ")))));
      },
      terminals: (a) => scroll("agents-terminals").children(running(a).map((s, i) => h_flex().id(`terminal-${i}`).flex_none().px(8).py(6).gap(8).items_center()
          .child(glyph("running", 14, t.ansi4)).child(div().w(64).flex_none().truncate().child(s.address.split("/").pop()))
          .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12).text_color(t.muted).child(this.short(s.cwd ?? "")))
          .child(quiet(s.status ?? ""))))
        .when(!running(a).length, (el) => el.child(div().p(8).child(quiet("Not running in Herdr on this machine.")))),
    };
    const about1 = (a) => [a.program ? `Installed: ${this.short(a.program)}` : a.id.startsWith("session-") ? "Found in a terminal" : "Has settings here, but its command was not found",
      ...(a.setup ? [isReady(a.setup) ? "connected to the other agents" : "not connected to the other agents"] : [])].join("  ·  ");
    const tabs = (a) => [...(a.instructions ? [["instructions", "Instructions", a.instructions.filter((f) => f.size !== null).length], ["skills", "Skills", a.skills.length], ["hooks", a.extensions ? "Extensions" : "Hooks", a.hooks.length]] : []), ...(tellsUsage(a.key) ? [["usage", "Usage", most(a) ? percent(most(a)) : ""]] : []), ["terminals", "Running", running(a).length]];

    const agentPane = (a) => {
      const all = tabs(a), tab = all.some(([id]) => id === this.tab) ? this.tab : all[0][0];
      return v_flex().size_full().gap(8)
        .child(h_flex().flex_none().gap(10).items_center().px(8).child(mark(a, 26)).child(v_flex().flex_1().min_w(0)
          .child(div().truncate().font_semibold().child(a.name)).child(div().truncate().text_size(12).text_color(t.muted).child(about1(a)))))
        .child(h_flex().flex_none().when(narrow, (el) => el.flex_wrap()).gap(4).px(4).children(all.map(([id, label, n]) => hold(h_flex().id(`tab-${id}`)).h(28).px(9).gap(5).items_center().rounded(7).cursor_pointer()
          .when(id === tab, (el) => el.bg(t.selected)).when(id !== tab, (el) => el.text_color(t.muted).hover((s) => s.bg(t.hover)))
          .on_click((_e, cx) => { this.tab = id; if (id === "usage") this.grow(cx, [a.id]); this.at ??= a.id; this.keepView(); cx.notify(); }).child(label).child(div().text_size(11).text_color(t.dim).child(String(n))))))
        .when(!a.instructions, (el) => el.child(div().flex_none().px(8).child(quiet("Which files this agent reads is not known here yet, so only its terminals are shown."))))
        .child(lists[tab](a));
    };

    const files = [...new Set(this.linked.map((a) => a.ruleFile).filter(Boolean))].map((f) => `~/${f}`).join(", ");
    const linksPane = () => v_flex().size_full().gap(10).px(8)
      .child(div().flex_none().font_semibold().child("Talking to each other"))
      .child(div().flex_none().child(quiet("Connected agents pass work to each other through Herdr. Tell one “give this to Codex” and it knows how.")))
      .child(scroll("agents-list").children(this.linked.map((a, i) => h_flex().id(`link-${i}`).flex_none().py(5).gap(9).items_start()
          .child(div().mt(5).size(8).flex_none().rounded(4).bg(isReady(a) ? t.ansi2 : t.ansi3))
          .child(v_flex().flex_1().min_w(0).gap(1).child(a.name).children(about(a).map(quiet)))))
        .when(Boolean(files), (el) => el.child(div().pt(6).child(quiet(`${this.missing ? "Connect adds herdr-core's skill where it is missing" : "The agents have herdr-core's skill"}, and these instructions in ${files}:`)))
          .child(v_flex().flex_none().p(10).my(6).rounded(9).border_1().border_color(t.border).font_family(MONO).text_size(11).text_color(t.muted)
            .children(RULE.replace(/\n +(?=\S)|(?<=[^\n])\n(?=[A-Z"][^\n]*)/g, " ").split("\n").map((l) => div().flex_none().child(l || " ")))))
        .when(this.linked.some((a) => a.server === "on"), (el) => el.child(quiet("It also turns off Codex's daemon_auto_start, so that each new Codex runs in its own terminal."))))
      .child(h_flex().flex_none().gap(8).justify_end()
        .when(this.linked.some((a) => a.rule), (el) => el.child(button("agents-remove", "Remove instructions", idle, false, (cx) => this.disconnect(cx))))
        .when(this.missing, (el) => el.child(button("agents-connect", "Connect", idle, true, (cx) => this.connect(cx)))));

    const readers = file && !file.fixed ? agents.filter((a) => a.instructions?.some((f) => f.path === file.path)).map((a) => a.name) : [];
    const filePane = () => v_flex().size_full().gap(8).px(8)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(button("file-back", "Back", this.busy !== "Saving…", false, (cx) => this.leave(cx)))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12).child(this.short(file.path)))
        .when(!file.fixed, (el) => el.child(button("file-save", "Save", idle && file.dirty && !file.clash, true, (cx) => this.save(cx)))))
      .when(readers.length > 1, (el) => el.child(div().flex_none().child(quiet(`Read by ${readers.join(", ")}.`))))
      .when(file.long, (el) => el.child(div().flex_none().child(quiet("This file is too long to change here."))))
      .when(!file.fixed && hasRule(file.first), (el) => el.child(div().flex_none().child(quiet("The part between the “herdr-files agents” lines is from Connect."))))
      .child(hold(div().id("file-body")).flex_1().min_h(0).rounded(9).border_1().border_color(t.border).bg(t.background).overflow_hidden().child(Editor.new(file.editor).size_full().text_color(t.foreground)))
      .when(Boolean(file.clash) && !file.asking, (el) => el.child(h_flex().flex_none().gap(8).items_center().child(div().flex_1().text_color(t.ansi1).child("Not saved: the file was changed while you edited it."))
        .child(button("file-theirs", "Load that version", idle, false, (cx) => this.leave(cx, () => this.open(cx, file.path), true)))
        .child(button("file-mine", "Replace it with mine", idle, true, (cx) => this.save(cx, true)))))
      .when(Boolean(file.asking), (el) => el.child(h_flex().flex_none().gap(8).items_center().child(div().flex_1().child("Your changes are not saved."))
        .child(button("file-stay", "Keep editing", true, false, (cx) => { file.asking = false; file.editor.focus(); cx.notify(); }))
        .child(button("file-drop", "Discard them", true, true, (cx) => this.leave(cx, file.asking, true)))));

    const pane = file ? filePane() : this.all && found ? usagePane() : links && this.linked.length ? linksPane() : agent ? agentPane(agent) : div().p(8).text_color(t.dim).child(found ? "Nothing to show." : this.busy ?? "");
    // For both the list and the usage of all, as both show how much is used.
    const asked = agents.filter((a) => tellsUsage(a.key) && a.program), read = Math.max(0, ...asked.map((a) => usage(a)?.read ?? 0)), often = every();
    const foot = () => h_flex().flex_none().h(26).gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(asked.some((a) => usage(a)?.busy) ? "Reading usage…" : read ? `Usage read at ${clock(read)}` : ""))
      .child(hold(h_flex().id("agents-every")).h(26).px(9).gap(6).flex_none().items_center().rounded(7).border_1().border_color(t.border).bg(t.raised).text_size(12).cursor_pointer()
        .accessibility_label("Auto refresh").tooltip("How often usage is read again while this window is open").hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.menu = true; cx.notify(); })
        .child(div().text_color(t.muted).child("Auto refresh:")).child(TIMES.find(([n]) => n === often)[1]).child(glyph("chevron", 12, t.muted)));
    const choose = () => div().id("agents-menu-back").absolute().top(0).left(0).size_full()
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.menu = false; cx.notify(); })
      .child(hold(v_flex().id("agents-menu")).absolute().right(pad).bottom(pad + 30).w(150).p(5).rounded(9).border_1().border_color(t.border).bg(t.popover).shadow_lg()
        .children(TIMES.map(([n, label]) => h_flex().id(`every-${n}`).h(28).flex_none().px(9).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { setShared(EVERY, n); this.menu = false; cx.notify(); })
          .child(div().flex_1().child(label)).when(n === often, (el) => el.child(glyph("check", 11, t.accent))))));

    const frame = (el) => (docked ? measured(el, this) : resizable(el, this, SIZE));
    return frame(v_flex().id("herdr-files-agents-window")).track_focus(this.handle).relative().p(pad).gap(docked ? 10 : 12).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (file && e.key === "s" && (e.modifiers?.control || e.modifiers?.platform)) { cx.stop_propagation(); return this.save(cx); }
        if (e.key !== "escape") return;
        cx.stop_propagation();
        if (this.menu) { this.menu = false; cx.notify(); }
        else if (file) this.leave(cx);
        else if (!docked) close();
      })
      .child(titleBar(h_flex().id("agents-title"), "herdr-files-agents", () => this.about(), this.wait).flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(docked ? 14 : 15).font_semibold().child(`${docked ? "Agents" : "AI agents"} on ${this.on ?? "this computer"}`))
        // In the panel a file stays open while it is hidden.
        .child(headButton("agents-usage-button", "usage", "Usage", this.all ? "Back to the agents" : "How much all agents here have used", narrow)
          .border_color(this.all ? `${t.accent}59` : t.input).bg(this.all ? t.selected : t.raised).text_color(this.all ? t.accent : t.foreground)
          .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.leave(cx, () => {
            this.all = !this.all;
            this.keepView();
            this.grow(cx, this.all ? (this.found?.agents ?? []).map((a) => a.id) : []);
            // Anew only if it was a while ago.
            if (this.all && this.found) this.ask(cx, FRESH);
          })))
        .children([refreshButton("agents-again", idle && !file, (cx) => this.look(cx, true), narrow), dockButton("herdr-files-agents", () => this.about(), this.wait, bare),
          closeButton("agents-close", (cx) => (docked ? close() : this.quit(cx)), bare)].filter(Boolean)))
      .child((narrow ? v_flex() : h_flex()).flex_1().min_h(0).rounded(9).border_1().border_color(t.border).overflow_hidden()
        .when((!narrow || !file) && (file || !this.all), (el) => el.child(side)).child(div().flex_1().min_w(0).min_h(0).when(!narrow, (el) => el.h_full()).px(8).py(10).child(pane)))
      .when(Boolean(this.error ?? this.note), (el) => el.child(div().flex_none().text_color(this.error ? t.ansi1 : t.ansi2).child(this.error ?? this.note)))
      .when(Boolean(this.busy) && Boolean(found), (el) => el.child(div().flex_none().text_color(t.dim).child(this.busy)))
      .when(!file && asked.length > 0, (el) => el.child(foot()))
      .when(this.menu && !file, (el) => el.child(choose()));
  }
}
