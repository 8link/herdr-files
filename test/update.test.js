import { test } from "node:test";
import assert from "node:assert/strict";
import { updateCommand, outcome } from "../mods/herdr-files-update/update.js";
import { commits, newest, look, isDue, holdUp, waiting } from "../mods/herdr-files-update/versions.js";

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

test("knows what is newer, and when to ask", async () => {
  const sha = (n) => String(n).repeat(40), entry = (n) => `<entry>
    <id>tag:github.com,2008:Grit::Commit/${sha(n)}</id>
    <title>\n        Chan…\n    </title>
    <content type="html">
      &lt;pre style=&#39;white-space:pre-wrap;width:81ex&#39;&gt;Change ${n}${n === 2 ? "&lt;/pre&gt;" : " &amp;lt;it&amp;#39;s&amp;gt;\n\nmore&lt;/pre&gt;"}
    </content>
  </entry>`, feed = `<feed>${[3, 2, 1].map(entry).join("")}</feed>`, list = commits(feed);
  assert.deepEqual(newest(list, sha(1)), { latest: sha(3), ahead: 2, more: false, changes: ["Change 3 <it's>", "Change 2"] });
  assert.deepEqual(newest(list, sha(3)), { latest: sha(3), ahead: 0, more: false, changes: [] });
  assert.equal(newest(list, sha(9)).more, true);
  assert.equal(newest(list, null).ahead, null);
  assert.throws(() => newest(commits("<html>"), null), /no list/);
  const answer = (status) => async () => ({ status, ok: status === 200, text: async () => feed });
  assert.equal((await look(answer(200), sha(2), 5)).at, 5);
  await assert.rejects(look(answer(500), sha(2)), /500/);

  const now = 1e12, found = { from: sha(1), ahead: 2, at: now - 10 * 60000 };
  assert.ok(isDue(null, sha(1), false, now) && isDue(found, sha(2), false, now) && isDue(found, sha(1), true, now));
  assert.ok(isDue(found, sha(1), false, now + 3600000) && !isDue(found, sha(1), true, found.at + 1000));
  assert.ok(!isDue(found, sha(1), false, now) && !isDue(null, null, true, now));
  assert.match(holdUp((k) => (k.endsWith("transfer") ? now - 1000 : null), now), /copied/);
  assert.equal(holdUp(() => now - 60000, now), null);

  const u = { app: { updates: true, ready: null, available: "2", downloading: false }, core: { ready: "3", managed: null }, mode: "notify", off_because: null };
  assert.deepEqual(waiting(u, found, sha(1)), ["Herdr 2", "herdr-core 3", "herdr-files"]);
  assert.deepEqual(waiting({ ...u, off_because: "X" }, found, sha(2)), []);
  assert.deepEqual(waiting({ ...u, mode: "auto", app: { ...u.app, downloading: true }, core: { ready: "3", managed: "brew" } }, null, sha(2)), []);
});
