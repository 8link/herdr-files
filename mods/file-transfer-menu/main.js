// The terminal right-click menu with file transfer added. A layout uses it with
// "terminal_menu": "file-transfer-menu". A terminal menu replaces Herdr's whole
// menu, so its pane items are repeated here (after Herdr's own `menu` mod,
// Apache-2.0, https://github.com/herdrdev/herdr-app).

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, terminals, panes } from "herdr";

const TRANSFER = "transfer", LINE = "line";

function items() {
  const target = props()?.target ?? {};
  const all = terminals();
  const term = all.find((t) => t.address === target.terminal);
  const parent = term?.parent && all.find((t) => t.address === term.parent);
  const toProgram = term?.labels?.["herdr.right-click"] === "program";
  const inTab = panes().some((p) => p.pane === target.pane);
  return [
    // Only terminals on another machine have somewhere to transfer to.
    ...(target.terminal?.includes("/")
      ? [["Send files…", TRANSFER, { terminal: target.terminal, action: "send" }], ["Download files…", TRANSFER, { terminal: target.terminal }], [null, LINE]]
      : []),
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
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  choose(item) {
    if (!item) return;
    closeOverlay(props()?.overlay);
    if (item[1] === TRANSFER) openOverlay({ mod: "file-transfer", kind: "window", width: 560, height: 560, props: item[2] });
    else run(item[1], item[2]);
  }

  render(_cx) {
    const t = theme();
    const all = items(), list = all.filter((i) => i[1] !== LINE);
    this.at = Math.max(0, Math.min(this.at, list.length - 1));
    return v_flex().id("transfer-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % Math.max(1, list.length);
        else if (e.key === "up") this.at = (this.at + list.length - 1) % Math.max(1, list.length);
        else if (e.key === "enter") this.choose(list[this.at]);
        else if (e.key === "escape") closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .children(all.map((item, i) =>
        item[1] === LINE
          ? div().id(`line-${i}`).mx(7).my(4).h(1).bg(t.border)
          : h_flex().id(`item-${i}`).h(31).px(8).items_center().rounded(7).cursor_pointer().text_color(t.foreground)
              .when(item === list[this.at], (el) => el.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .on_click(() => this.choose(item))
              .child(item[0])));
  }
}
