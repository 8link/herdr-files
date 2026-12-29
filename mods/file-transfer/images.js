// The short-lived copies the viewer needs of images: Herdr shows only those in its own folder.
// Each is in a folder of its own, named after the time, so that ones left by a crash can be told.

import * as fs from "fs/promises";
import { appHome, window } from "herdr";
import { joinPath } from "./transfer.js";

const FOLDER = "herdr-files-view", OLD = 60 * 60 * 1000;

/** { path, file, source }: a new folder, the file to make in it, and that file as `image()` takes it. */
export async function newImageFolder(home, windows) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const path = ["data", FOLDER, id].reduce((folder, name) => joinPath(folder, name, windows), home);
  await fs.mkdir(path, { recursive: true });
  return { path, file: joinPath(path, "image", windows), source: `data/${FOLDER}/${id}/image` };
}

export async function dropImageFolder({ path, file }) {
  // By name first: Herdr may not let mods list its folder if HERDR_APP_HOME puts it outside the home folder.
  await fs.unlink(file).catch(() => {});
  await fs.rmdir(path).catch(() => clear(path, window()?.platform === "windows")).catch(() => {});
}

async function clear(path, windows) {
  for (const entry of await fs.readdir(path, { withFileTypes: true })) {
    const inner = joinPath(path, entry.name, windows);
    await (entry.isDirectory() ? clear(inner, windows) : fs.unlink(inner));
  }
  await fs.rmdir(path);
}

/** Removes what an app that ended too early has left. */
export async function sweepImages() {
  const windows = window()?.platform === "windows", all = ["data", FOLDER].reduce((folder, name) => joinPath(folder, name, windows), appHome());
  for (const name of await fs.readdir(all).catch(() => []))
    if (parseInt(name, 36) < Date.now() - OLD) await clear(joinPath(all, name, windows), windows).catch(() => {});
}
