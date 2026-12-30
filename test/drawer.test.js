import { test } from "node:test";
import assert from "node:assert/strict";
import { fileOf, titleOf, aboutOf, load, update, put, edit, twice, listed, fieldsOf, filled, typed, send } from "../mods/herdr-files-drawer/drawer.js";

const memory = (text = null) => ({
  text, writes: 0,
  async read() { return this.text; },
  async write(_path, next, expected) { if (expected !== this.text) throw new Error("The file changed while saving."); this.text = next; this.writes++; },
});
const item = (id, name, text, more = {}) => ({ id, name, text, created: 1, changed: 1, ...more });

test("keeps items in a file, and never writes over one it can't read", async () => {
  assert.equal(fileOf("C:\\x\\", "notes"), "C:\\x/data/herdr-files-drawer/notes.json");
  const disk = memory();
  assert.deepEqual(await load(disk, "f"), []);
  await update(disk, "f", (items) => put(items, item("a", "One", "text"), null));
  assert.equal((await load(disk, "f"))[0].text, "text");
  await update(disk, "f", () => {});
  assert.equal(disk.writes, 1);
  for (const bad of ["{", "[]", '{"version":2,"items":[]}']) {
    const other = memory(bad);
    await assert.rejects(update(other, "f", (items) => put(items, item("a", "", "x"), null)));
    assert.equal(other.text, bad);
  }
});

test("tries again when another window was faster", async () => {
  const disk = memory(), read = disk.read;
  let first = true;
  disk.read = async function () {
    const was = await read.call(this);
    if (first) { first = false; this.text = JSON.stringify({ version: 1, items: [item("b", "Other", "")] }); }
    return was;
  };
  const { items } = await update(disk, "f", (all) => put(all, item("a", "Mine", ""), null));
  assert.deepEqual(items.map((x) => x.id), ["b", "a"]);
});

test("keeps both when an item was changed twice", () => {
  const items = [item("a", "N", "theirs", { space: "s", pinned: true })];
  const copy = put(items, item("a", "N", "mine"), { name: "N", text: "before" });
  assert.deepEqual(items.map((x) => x.text), ["theirs", "mine"]);
  assert.ok(copy.id !== "a" && copy.space === "s" && !copy.pinned && copy.name === "N (my copy)");
  // Not when both did the same, nor for one that nobody else touched.
  assert.equal(put(items, item("a", "N", "theirs"), { name: "N", text: "before" }).id, "a");
  assert.equal(put(items, item("a", "N", "next"), { name: "N", text: "theirs" }).pinned, true);
  assert.equal(items.length, 2);
  // Typing brings a deleted one back.
  edit(items, "a", { deleted: 5 });
  assert.equal(put(items, item("a", "N", "more"), { name: "N", text: "next" }).deleted, undefined);
});

test("drops the oldest deleted ones, and only those, for room", async () => {
  const disk = memory(), big = "x".repeat(300000);
  await update(disk, "f", (all) => { for (let i = 0; i < 4; i++) all.push(item(`d${i}`, "", big, { deleted: 10 + i })); all.push(item("a", "", big)); });
  assert.deepEqual((await load(disk, "f")).map((x) => x.id), ["d2", "d3", "a"]);
  await assert.rejects(update(disk, "f", (all) => { for (let i = 0; i < 4; i++) all.push(item(`n${i}`, "", big)); }), /no more room/);
  assert.equal((await load(disk, "f")).length, 3);
});

test("lists, names and copies", () => {
  const items = [item("a", "", "# Plan\n\nfirst step", { space: "s", changed: 3 }), item("b", "Review", "look at it", { changed: 2, pinned: true }), item("c", "x", "", { deleted: 9 }), item("d", "Old", "plan b", { changed: 1, used: 8 })];
  assert.deepEqual([titleOf(items[0]), aboutOf(items[0]), aboutOf(items[1]), titleOf(item("", "", " ")), aboutOf(item("", "Plan", "# Plan\nnext"))], ["Plan", "first step", "look at it", "Untitled", "next"]);
  const ids = (how) => listed(items, how).map((x) => x.id).join("");
  assert.deepEqual([ids(), ids({ query: "PLAN" }), ids({ space: "s" }), ids({ deleted: true }), ids({ query: "plan step" })], ["bda", "da", "a", "c", "a"]);
  assert.equal(twice(items, "b").name, "Review (copy)");
  assert.equal(edit(items, "b", { pinned: null }).pinned, undefined);
});

test("fills in fields once", () => {
  const text = "Look at {{ file }} and {{file}} in {{folder}}, {{}} {{x}}";
  assert.deepEqual(fieldsOf(text), ["file", "folder", "x"]);
  assert.equal(filled(text, { file: "$& {{folder}}", folder: "/p", x: "" }), "Look at $& {{folder}} and $& {{folder}} in /p, {{}} {{x}}");
  assert.equal(filled("{{toString}}", {}), "{{toString}}");
});

test("types no keys", () => {
  assert.equal(typed("a\r\nb\x1b[201~\x03\tc\n\n"), "a\nb[201~\tc");
});

test("sends through herdr-core and says why not", async () => {
  let ran;
  await send(async (...a) => { ran = a; return { code: 0, stdout: "", stderr: "" }; }, "box/t1", "-x");
  assert.deepEqual(ran.slice(0, 2), ["hc", ["send", "--json", "--", "box/t1", "-x"]]);
  await assert.rejects(send(async () => ({ code: 1, stdout: "", stderr: '{"error":{"kind":"blocked","message":"it is blocked"}}\n' }), "t1", "x"), /^Error: it is blocked$/);
});
