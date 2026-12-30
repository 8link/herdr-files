// The terminal right-click menu with file transfer added. A layout uses it with
// "terminal_menu": "file-transfer-menu". A terminal menu replaces Herdr's whole
// menu, so its pane items are repeated here (after Herdr's own `menu` mod,
// Apache-2.0, https://github.com/herdrdev/herdr-app).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, terminals, panes, spaces, focused, terminalRows } from "herdr";
import { openTool, openWindow } from "./dock.js";
import { selectedText, copiedText, webAddress, PATH_ROWS } from "./selection.js";

const TRANSFER = "transfer", LINE = "line", WEB = "web", SAVE = "save", COPY = "terminal.copy", PASTE = "terminal.paste";

// The icon of an item, by the start of its text.
const ICONS = [["Copy", "copy"], ["Save as note", "note"], ["Save as prompt", "prompt"], ["Preview", "preview"], ["Download", "download"], ["Paste", "paste"], ["Send files", "send"], ["Browse", "folder"], ["Rename", "rename"],
  ["Split right", "right"], ["Split down", "down"], ["Zoom", "zoom"], ["Send back", "back"], ["Close", "close"], ["", "mouse"]];
const iconOf = ([label, does]) => (does === WEB ? "web" : ICONS.find(([start]) => label.startsWith(start))[1]);
// Those for what is selected stand out.
const standsOut = ([, does, args]) => does === COPY || does === PASTE || does === WEB || does === SAVE || Boolean(args?.preview || args?.download);

const isFocused = ({ pane, terminal }) => { const f = focused(); return f?.pane === pane && (f.shown ?? f.terminal) === terminal; };

// What is selected in the terminal the menu is for.
const selected = (term) => (term?.selection ? selectedText(term.selection, (from, count) => terminalRows(term.address, from, count)) : "");

// What a program that takes the whole screen has selected itself. Elsewhere the clipboard is not read.
function selectedByProgram(cx) {
  const target = props()?.target ?? {};
  const term = terminals().find((t) => t.address === target.terminal);
  if (!term || term.selection || panes().find((p) => p.pane === target.pane)?.scroll) return "";
  const total = terminalRows(term.address, 0, 1)?.total ?? 0;
  const rows = total ? terminalRows(term.address, Math.max(0, total - 128), 128)?.rows ?? [] : [];
  return rows.length ? copiedText(cx.read_from_clipboard(), rows) : "";
}

function items(byProgram) {
  const target = props()?.target ?? {};
  const all = terminals();
  const term = all.find((t) => t.address === target.terminal);
  const parent = term?.parent && all.find((t) => t.address === term.parent);
  const toProgram = term?.labels?.["herdr.right-click"] === "program";
  const pane = panes().find((p) => p.pane === target.pane), inTab = Boolean(pane);
  // Herdr copies from and pastes into the focused pane, so only where that is sure to be this terminal.
  const reachable = inTab && (pane.terminal === target.terminal || isFocused(target));
  const selection = selected(term) || byProgram, text = selection.split("\n").length > PATH_ROWS ? "" : selection;
  const space = spaces().find((s) => s.tabs.some((x) => x.id === pane?.tab))?.id ?? null;
  const keep = selection ? [["Save as note…", SAVE, { kind: "notes", text: selection, space }], ["Save as prompt…", SAVE, { kind: "prompts", text: selection, space }]] : [];
  // Of any text: whether it names a file shows only when looked for.
  const url = webAddress(text);
  const preview = url ? [["Preview", WEB, url]] : text ? [["Preview", TRANSFER, { terminal: target.terminal, preview: text }]] : [];
  const download = text && !url && target.terminal?.includes("/") ? [["Download this file", TRANSFER, { terminal: target.terminal, download: text }]] : [];
  return [
    ...(reachable ? [...preview, ...(term?.selection ? [["Copy", COPY]] : []), ...download, ["Paste", PASTE], [null, LINE], ...(keep.length ? [...keep, [null, LINE]] : [])] : selection ? [...preview, ...download, ...keep, [null, LINE]] : []),
    ...(target.terminal?.includes("/")
      ? [["Send files…", TRANSFER, { terminal: target.terminal, action: "send" }], ["Download files…", TRANSFER, { terminal: target.terminal }], [null, LINE]]
      // On this computer there is nothing to transfer, but files to look at.
      : target.terminal ? [["Browse files…", TRANSFER, { terminal: target.terminal }], [null, LINE]] : []),
    ...(inTab
      ? [
          ["Rename", "pane.rename", { pane: target.pane }],
          ["Split right", "pane.split", { direction: "right", pane: target.pane }],
          ["Split down", "pane.split", { direction: "down", pane: target.pane }],
          ["Zoom", "pane.zoom", { pane: target.pane }],
        ]
      : []),
    ...(term ? [[toProgram ? "Use Herdr right-click menu" : "Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: toProgram ? "menu" : "program" }]] : []),
    ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
    ...(inTab ? [[null, LINE], ["Close pane", "pane.close", { pane: target.pane }]] : []),
  ];
}

export default class TransferMenu extends View {
  init(_props, cx) {
    this.at = 0;
    this.byProgram = selectedByProgram(cx);
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  choose(item, cx) {
    if (!item) return;
    if (item[1] === COPY || item[1] === PASTE) {
      // Before closing: until then no other terminal has the keyboard, so the focused pane is what counts.
      const { target } = props();
      if (!isFocused(target)) run("pane.focus", { pane: target.pane });
      run(item[1]);
      return void closeOverlay(props().overlay);
    }
    closeOverlay(props()?.overlay);
    // In the browser of the computer this window is on, wherever the terminal is.
    if (item[1] === WEB) cx.open_url(item[2]);
    else if (item[1] === SAVE) openWindow("herdr-files-drawer", { save: item[2] });
    // What is about a single file has a small window of its own.
    else if (item[1] === TRANSFER) (item[2].preview || item[2].download ? openWindow : openTool)("file-transfer", item[2]);
    else run(item[1], item[2]);
  }

  render(_cx) {
    const t = theme();
    const all = items(this.byProgram), list = all.filter((i) => i[1] !== LINE);
    this.at = Math.max(0, Math.min(this.at, list.length - 1));
    return v_flex().id("transfer-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % Math.max(1, list.length);
        else if (e.key === "up") this.at = (this.at + list.length - 1) % Math.max(1, list.length);
        else if (e.key === "enter") this.choose(list[this.at], cx);
        else if (e.key === "escape") closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .children(all.map((item, i) =>
        item[1] === LINE
          ? div().id(`line-${i}`).mx(7).my(4).h(1).bg(t.border)
          : h_flex().id(`item-${i}`).h(31).px(8).gap(9).items_center().rounded(7).cursor_pointer().text_color(t.foreground)
              .when(item === list[this.at], (el) => el.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.choose(item, cx))
              .child(svg(`mods/file-transfer-menu/${iconOf(item)}.svg`).size(15).flex_none().text_color(standsOut(item) ? t.accent : t.muted))
              .child(div().flex_1().min_w(0).truncate().child(item[0]))));
  }
}
