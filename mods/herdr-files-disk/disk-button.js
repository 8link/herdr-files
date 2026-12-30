// The Disk button of the tab bar: shows how much is free on the disk of the shown workspace.
// The installer copies this file, disk.js and workspace.js into its copy of the tab bar.

import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, checking, theme, window, settings } from "herdr";
import { diskOf, sizeText, isLow } from "./disk.js";
import { workspace } from "./workspace.js";
import { toolButton, patience } from "./dock.js";

/** The room the button takes with its label. */
export const DISK_WIDTH = 112;
const EVERY = 5 * 60000;

/** `calm`: from patience() in dock.js. */
export const diskHost = (calm) => ({ exec: calm(exec), windows: window()?.platform === "windows" && !settings()?.wsl });

/** Keeps the numbers up to date while the tab bar lives. */
export function watchDisk(cx) {
  const state = { disk: null, on: null };
  if (checking()) return state;
  const calm = patience(cx);
  cx.spawn(async (cx) => {
    for (let key = null, at = 0; ; await cx.sleep(2000)) {
      const place = workspace(), now = place && `${place.on}\n${place.folder}`;
      if (now === key && Date.now() - at < EVERY) continue;
      // Not another workspace's number meanwhile.
      if (now !== key && state.disk) { state.disk = null; cx.notify(); }
      key = now;
      at = Date.now();
      const disk = place && await diskOf(diskHost(calm), place.on, place.folder).catch(() => null);
      Object.assign(state, { disk, on: place?.on ?? null });
      cx.notify();
    }
  });
  return state;
}

export function diskButton({ disk, on }, label, tool = toolButton()) {
  const t = theme(), low = disk && isLow(disk);
  const where = `Disk space on ${on ?? "this computer"}`;
  return tool(h_flex().id("herdr-files-disk").h(28).px(9).gap(6).flex_none().items_center().rounded(7)
    .accessibility_label("Disk space").tooltip(disk ? `${where}: ${sizeText(disk.total - disk.free)} used, ${sizeText(disk.free)} free` : "Disk space")
    .text_size(12.5).text_color(low ? t.ansi1 : t.muted).hover((s) => s.bg(t.hover)), "herdr-files-disk")
    .child(svg("mods/herdr-files-disk/disk.svg").size(14))
    .when(label, (el) => el.child(disk ? `${sizeText(disk.free)} free` : "Disk"));
}
