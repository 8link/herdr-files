import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { look, write, rename, remove, fileName, freeName, fromFile, toFile, pathOf, MOST } from "../mods/herdr-files-drawer/project.js";

const windows = process.platform === "win32";
const home = fs.realpathSync.native(fs.mkdtempSync(join(os.tmpdir(), "hf-notes-")));
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));
const read = async (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const host = {
  windows, read,
  write: async (p, text, old) => { if ((await read(p)) !== old) throw new Error("The file changed outside Herdr."); fs.writeFileSync(p, text); },
  exec: (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { env: { ...process.env, HOME: home }, maxBuffer: 1e8 }, (e, stdout, stderr) => (e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr })))),
};
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

test("makes names that files can have", () => {
  assert.deepEqual(["a/b: c?", "..x", "con", "  ", "x. ", "żółć"].map(fileName), ["a b c", "x", "_con", "Note", "x", "żółć"]);
  assert.ok(fileName("x".repeat(300)).length === 80);
  assert.equal(freeName("A", ["a", "A (2)"]), "A (3)");
  assert.equal(toFile("a\nb", "\ufeffx\r\ny"), "\ufeffa\r\nb\r\n");
  assert.equal(fromFile("\ufeffa\r\nb\r\n"), "a\nb");
});

test("keeps notes in the top folder of a repository, unseen by git", async () => {
  const top = join(home, "it's a 'repo'"), sub = join(top, "src");
  fs.mkdirSync(sub, { recursive: true });
  git(top, "init", "-q");
  fs.writeFileSync(join(top, ".git", "info", "exclude"), "last");
  let seen = await look(host, null, sub);
  assert.deepEqual([seen.root, seen.notes], [top, []]);
  assert.ok(!fs.existsSync(join(top, ".notes")));
  const text = "# Plan 'a' \"b\" $x `y`\nżółć\n\n";
  await write(host, null, top, "The plan", null, text);
  assert.equal(fs.readFileSync(join(top, ".notes", "The plan.md"), "utf8"), text);
  assert.equal(git(top, "status", "--porcelain").trim(), "");
  assert.equal(fs.readFileSync(join(top, ".git", "info", "exclude"), "utf8"), "last\n/.notes/\n");
  // Only once: somebody who takes it out wants them in git.
  fs.writeFileSync(join(top, ".git", "info", "exclude"), "");
  await write(host, null, top, "Two", null, "2");
  assert.match(git(top, "status", "--porcelain"), /\.notes/);
  seen = await look(host, null, sub);
  assert.deepEqual(seen.notes.map((n) => [n.name, n.text]).sort(), [["The plan", text.slice(0, -1)], ["Two", "2"]]);
  assert.ok(Math.abs(seen.notes[0].changed - Date.now()) < 60000);
});

test("never writes over a change or another note", async () => {
  const dir = join(home, "plain");
  fs.mkdirSync(dir);
  await write(host, null, dir, "a", null, "one\n");
  await assert.rejects(write(host, null, dir, "a", null, "new"), (e) => e.changed);
  await assert.rejects(write(host, null, dir, "a", "one", "new"), (e) => e.changed);
  await write(host, null, dir, "a", "one\n", "two");
  await write(host, null, dir, "b", null, "b");
  await assert.rejects(rename(host, null, dir, "a", "b"));
  await rename(host, null, dir, "a", "A c");
  await assert.rejects(remove(host, null, dir, "A c", "one"), /changed/);
  await remove(host, null, dir, "A c", "two");
  await assert.rejects(write(host, null, dir, "A c", "two", "x"), (e) => e.changed);
  await assert.rejects(write(host, null, dir, "c", null, "x".repeat(MOST + 1)), /too long/);
  assert.deepEqual(fs.readdirSync(join(dir, ".notes")), ["b.md"]);
  // The folder is there only as long as something is in it.
  await remove(host, null, dir, "b", "b");
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(pathOf("C:\\x\\", "a"), "C:\\x\\.notes\\a.md");
});

test("follows no links and counts long ones", { skip: windows }, async () => {
  const dir = join(home, "links");
  fs.mkdirSync(join(dir, ".notes"), { recursive: true });
  fs.writeFileSync(join(home, "secret"), "s");
  fs.symlinkSync(join(home, "secret"), join(dir, ".notes", "x.md"));
  fs.writeFileSync(join(dir, ".notes", "-n.md"), "dash");
  fs.writeFileSync(join(dir, ".notes", "big.md"), "x".repeat(MOST + 1));
  const seen = await look(host, null, dir);
  assert.deepEqual([seen.notes.map((n) => n.name), seen.big], [["-n"], 1]);
  await assert.rejects(write(host, null, dir, "x", "s", "t"), /link/);
  fs.mkdirSync(join(home, "other"));
  fs.symlinkSync(join(dir, ".notes"), join(home, "other", ".notes"));
  await assert.rejects(look(host, null, join(home, "other")), /link/);
  await assert.rejects(look(host, null, join(home, "gone")));
});

test("takes the home folder when there is no project", { skip: windows }, async () => assert.equal((await look(host, null, "/")).root, home));
