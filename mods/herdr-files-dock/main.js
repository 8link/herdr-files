// The right-click menu of the Transfer, Disk, Agents and Drawer buttons: where the window is, from now on.
// Props: { tool: the window's mod }.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, checking } from "herdr";
import { isDocked, placeTool } from "./dock.js";

const ITEMS = [["float", "Floating window", false], ["dock", "Docked on the right", true]];

export default class DockMenu extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.at = -1;
    if (!checking()) this.handle.focus();
  }

  choose(item) {
    const { tool, overlay } = props();
    closeOverlay(overlay);
    if (item) placeTool(tool, item[2]);
  }

  render(_cx) {
    const t = theme(), docked = !checking() && isDocked(props()?.tool);
    return v_flex().id("herdr-files-dock-menu").track_focus(this.handle).size_full().p(5).bg(t.popover).text_size(12.8).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") this.at = this.at === 0 ? 1 : 0;
        else if (e.key === "enter" && this.at >= 0) this.choose(ITEMS[this.at]);
        else if (e.key === "escape") this.choose(null);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(ITEMS.map((item, i) => h_flex().id(`dock-menu-${item[0]}`).h(30).px(8).gap(9).flex_none().items_center().rounded(6).cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click(() => this.choose(item))
        .child(svg(`mods/herdr-files-dock/${item[0]}.svg`).size(14).flex_none().text_color(t.muted)).child(div().flex_1().child(item[1]))
        .when(item[2] === docked, (el) => el.child(svg("mods/file-transfer/check.svg").size(13).flex_none().text_color(t.accent)))));
  }
}
