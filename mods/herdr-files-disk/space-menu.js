// What the right-click menu of a space offers besides Herdr's own items.
// The installer copies this file, and workspace.js, into its copy of the sidebar.

import { closeOverlay, props } from "herdr";
import { workspace } from "./workspace.js";
import { openTool } from "./dock.js";

/** Items as the sidebar's menu has them, about the space that was clicked and not the shown one. */
export function spaceTools(id) {
  const place = workspace(id);
  if (!place) return [];
  const item = (label, svg, mod, about) => ({ label, svg: `mods/${svg}.svg`, action: () => {
    closeOverlay(props().overlay);
    openTool(mod, about);
  } });
  const items = [
    // Files are found from a terminal, which a space may have none of.
    ...(place.terminal ? [item(place.on ? "Transfer files…" : "Browse files…", "file-transfer/transfer", "file-transfer", { terminal: place.terminal, folder: place.folder })] : []),
    item("Disk space", "herdr-files-disk/disk", "herdr-files-disk", { space: id }),
    item("AI agents", "herdr-files-agents/agents", "herdr-files-agents", { machine: place.on, folder: place.folder }),
    item("Notes", "herdr-files-drawer/drawer", "herdr-files-drawer", { space: id }),
  ];
  items[0].separated = true;
  return items;
}
