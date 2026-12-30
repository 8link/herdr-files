import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const tool = join(import.meta.dirname, "../install/copies.py"), skip = spawnSync("python3", ["-V"]).status !== 0 && "no python3";

test("makes the copies of Herdr's sidebar anew, but keeps what somebody changed", { skip }, (t) => {
  const home = fs.mkdtempSync(join(os.tmpdir(), "copies-")), mods = join(home, "mods"), own = join(mods, "sheet-side"), copy = `${own}-herdr-files`;
  t.after(() => fs.rmSync(home, { recursive: true }));
  const run = (...args) => { const r = spawnSync("python3", ["-I", tool, ...args], { encoding: "utf8" }); return { ok: r.status === 0, out: r.stdout + r.stderr }; };
  const olds = (part) => JSON.parse(fs.readFileSync(join(import.meta.dirname, `../install/${part}.json`), "utf8")).map((c) => c.old).join("\n");
  fs.mkdirSync(own, { recursive: true });
  const herdr = (more) => {
    fs.writeFileSync(join(own, "menus.js"), `${olds("space-menu")}\n// ${more} mods/sheet-side/x.svg`);
    fs.writeFileSync(join(own, "spaces.js"), olds("space-menu-size"));
    fs.writeFileSync(join(own, "mod.json"), "{}");
  };
  // As Herdr's mod.clone.
  const clone = () => {
    fs.cpSync(own, `${copy}-new`, { recursive: true });
    const menus = join(`${copy}-new`, "menus.js");
    fs.writeFileSync(menus, fs.readFileSync(menus, "utf8").replaceAll("mods/sheet-side/", "mods/sheet-side-herdr-files-new/"));
  };
  const make = () => { clone(); const r = run("finish", home, "sheet-side"); assert.ok(r.ok, r.out); assert.ok(!fs.existsSync(`${copy}-new`)); return r.out; };
  const menus = () => fs.readFileSync(join(copy, "menus.js"), "utf8");

  herdr("one ż");
  assert.ok(run("ready", home, "sheet-side").ok);
  assert.equal(make(), "");
  assert.match(menus(), /spaceTools[\s\S]*one ż mods\/sheet-side-herdr-files\/x\.svg/);
  assert.ok(fs.existsSync(join(copy, "space-menu.js")) && !run("stale", home).ok);
  // Herdr was updated.
  herdr("two, longer");
  assert.ok(run("stale", home).ok);
  assert.equal(make(), "");
  assert.ok(menus().includes("two, longer") && !run("stale", home).ok);
  // Somebody changed the copy.
  fs.appendFileSync(join(copy, "menus.js"), "\n// mine");
  herdr("three");
  assert.match(make(), /You changed/);
  assert.ok(menus().includes("// mine") && menus().includes("two, longer") && !run("stale", home).ok);
  // Cut short, or from before there were notes.
  fs.rmSync(join(copy, "herdr-files.json"));
  assert.match(make(), /The one before is in/);
  assert.ok(menus().includes("three") && !menus().includes("// mine"));
  assert.ok(fs.readFileSync(join(home, "herdr-files-backup", fs.readdirSync(join(home, "herdr-files-backup"))[0], "menus.js"), "utf8").includes("// mine"));
  // A Herdr our parts don't fit into.
  fs.writeFileSync(join(own, "menus.js"), "other");
  assert.ok(!run("ready", home, "sheet-side").ok && run("stale", home).ok);
  assert.ok(run("keep", home, "sheet-side").ok && !run("stale", home).ok && menus().includes("three"));

  const layout = join(home, "layouts", "my-herdr-files.json");
  fs.mkdirSync(join(home, "layouts"));
  fs.writeFileSync(layout, JSON.stringify({ a: [{ mod: "sheet-side" }, { mod: "sheet-side", props: { x: 1, part: "spaces" } }, { mod: "sheet-side", props: { part: "top" } }, { mod: "sheet-tabs" }] }));
  assert.ok(run("layout", layout, "1", "1").ok);
  const now = () => JSON.parse(fs.readFileSync(layout, "utf8")).a.map((b) => b.mod);
  assert.deepEqual(now(), ["sheet-side-herdr-files", "sheet-side-herdr-files", "sheet-side", "sheet-tabs-herdr-files"]);
  assert.ok(run("layout", layout, "", "").ok);
  assert.deepEqual(now(), ["sheet-side", "sheet-side", "sheet-side", "sheet-tabs"]);

  // The right panel gets the windows that can be docked, once.
  fs.writeFileSync(layout, JSON.stringify({ children: [{ id: "panel-body", type: "stack", active: "files", children: [{ id: "files" }, { id: "herdr-files-disk", mine: 1 }] }] }));
  for (let i = 0; i < 2; i++) assert.ok(run("layout", layout, "1", "1").ok);
  const panel = JSON.parse(fs.readFileSync(layout, "utf8")).children[0].children;
  assert.deepEqual(panel.map((b) => b.id), ["files", "herdr-files-disk", "file-transfer", "herdr-files-agents", "herdr-files-drawer"]);
  assert.deepEqual(panel[2].content, { mod: "file-transfer", props: { docked: true } });
});
