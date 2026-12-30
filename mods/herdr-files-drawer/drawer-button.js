// The Drawer button of the tab bar. The installer copies this file into its copy of the tab bar.

import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme } from "herdr";
import { toolButton } from "./dock.js";

/** The room the button takes with its label. */
export const DRAWER_WIDTH = 80;

export function drawerButton(label, tool = toolButton()) {
  const t = theme();
  return tool(h_flex().id("herdr-files-drawer").h(28).px(9).gap(6).flex_none().items_center().rounded(7)
    .accessibility_label("Drawer").tooltip("Your notes and prompts")
    .text_size(12.5).text_color(t.muted).hover((s) => s.bg(t.hover)), "herdr-files-drawer")
    .child(svg("mods/herdr-files-drawer/drawer.svg").size(14))
    .when(label, (el) => el.child("Drawer"));
}
