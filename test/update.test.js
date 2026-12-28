import { test } from "node:test";
import assert from "node:assert/strict";
import { updateCommand, outcome } from "../mods/herdr-files-update/update.js";

test("runs the installer of the system the app is on", () => {
  const home = "C:\\Users\\O'Neil\\.config\\herdr-app";
  const linux = updateCommand({ windows: false, wsl: false, home: "/h o" });
  assert.equal(linux.argv[0], "sh");
  assert.equal(linux.argv.at(-1), "/h o");
  assert.match(linux.shown, /install\.sh \| sh -s -- --update$/);
  const windows = updateCommand({ windows: true, wsl: false, home });
  assert.equal(windows.argv[0], "powershell");
  assert.ok(windows.argv.at(-1).includes("'C:\\Users\\O''Neil\\.config\\herdr-app'") && windows.argv.at(-1).includes(windows.shown));
  // Double quotes would not survive on the way through WSL.
  assert.ok(!windows.argv.at(-1).includes('"'));
  const wsl = updateCommand({ windows: true, wsl: true, home });
  assert.equal(wsl.argv[0], "sh");
  assert.equal(wsl.argv.at(-1), windows.argv.at(-1));
});

test("tells no update from an update and a failure", () => {
  assert.equal(outcome(0, "Downloading 8link/herdr-files (main)...\nNo update: you already have the newest version (1234567)."), "none");
  assert.equal(outcome(0, "Updated to 1234567."), "updated");
  assert.equal(outcome(1, "herdr-files: cannot download"), "failed");
  assert.equal(outcome(null, ""), "failed");
});
