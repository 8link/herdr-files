import { test } from "node:test";
import assert from "node:assert/strict";
import { pack, unpack, merge, told, typedPath, joined, store } from "../mods/herdr-files-drawer/backup.js";

const note = (id, name, text, space, where, more = {}) => ({ id, name, text, space, where, created: 1, changed: 2, ...more });
const shop = { id: "server/spA", name: "shop", machine: "server" }, blog = { id: "spB", name: "blog", machine: null };

test("what is exported comes back the same, without what was deleted", () => {
  const notes = [note("a", "One", "x\nż", shop.id, "old name", { pinned: true }), note("b", "Gone", "y", shop.id, "shop", { deleted: 5 })];
  const prompts = [{ id: "p", name: "Review", text: "{{file}}", created: 1, changed: 2, used: 3 }];
  const [file, ...rest] = pack({ notes, prompts }, [shop], "2026-12-30");
  assert.equal(rest.length, 0);
  assert.equal(file.name, "herdr-drawer-2026-12-30");
  const back = unpack(`\ufeff${file.text}`), items = [], other = [];
  assert.deepEqual(merge(items, back.notes, [shop]), { added: 1, both: 0, same: 0, away: 0 });
  assert.deepEqual(items, [{ ...notes[0], where: "shop" }]);
  merge(other, back.prompts, []);
  assert.deepEqual(other, prompts);
});

test("two files when one would be too long", () => {
  const long = "x".repeat(600000), files = pack({ notes: [note("a", "", long, "s", "s")], prompts: [{ id: "p", name: "", text: long }] }, [], "d");
  assert.deepEqual(files.map((f) => f.name), ["herdr-drawer-d-notes", "herdr-drawer-d-prompts"]);
  assert.equal(unpack(files[0].text).notes.length, 1);
  assert.equal(unpack(files[1].text).prompts.length, 1);
});

test("refuses other files", () => {
  for (const bad of ["", "{", "null", "[]", '{"version":1,"items":[]}']) assert.throws(() => unpack(bad), /not a file/);
  assert.throws(() => unpack('{"herdrFiles":"drawer","version":2}'), /newer/);
  assert.deepEqual(unpack('{"herdrFiles":"drawer","version":1,"notes":[null,3,{"id":1}],"prompts":{}}'), { notes: [], prompts: [] });
});

test("an import only adds, and doing it again adds nothing", () => {
  const mine = note("a", "One", "mine", shop.id, "shop"), items = [mine, note("b", "Same", "s", shop.id, "shop"), note("d", "Back", "d", shop.id, "shop", { deleted: 9 })];
  const was = structuredClone(items);
  const file = () => [note("a", "One", "theirs", shop.id, "shop"), note("b", "Same", "s", shop.id, "shop"), note("d", "Back", "d", shop.id, "shop"), note("zz", "Same", "s", shop.id, "shop")];
  assert.deepEqual(merge(items, file(), [shop]), { added: 2, both: 1, same: 2, away: 0 });
  assert.deepEqual(items.slice(0, 3), was);
  assert.equal(items[3].name, "One (imported)");
  assert.equal(new Set(items.map((x) => x.id)).size, items.length);
  assert.deepEqual(merge(items, file(), [shop]), { added: 0, both: 0, same: 4, away: 0 });
});

test("finds the space of a note on another computer", () => {
  const where = (x, spaces) => { const items = [], { away } = merge(items, [{ machine: null, ...x }], spaces); return [items[0].space, away]; };
  assert.deepEqual(where(note("a", "", "x", "vps/spA", "renamed"), [blog, shop]), [shop.id, 0]);
  assert.deepEqual(where(note("a", "", "x", "spC", "blog"), [blog, shop]), [blog.id, 0]);
  const two = [blog, { id: "server/spD", name: "blog", machine: "server" }];
  assert.deepEqual(where({ ...note("a", "", "x", "spC", "blog"), machine: "server" }, two), ["server/spD", 0]);
  assert.deepEqual(where({ ...note("a", "", "x", "spC", "blog"), machine: "third" }, two), ["spC", 1]);
  assert.deepEqual(where(note("a", "", "x", "spC", "other"), two), ["spC", 1]);
});

test("says what an import does", () => {
  const none = { added: 0, both: 0, same: 0, away: 0 };
  assert.deepEqual(told({ notes: none, prompts: { ...none, same: 1 } }, false), ["Nothing new in this file.", "1 is here already."]);
  assert.equal(told({ notes: { ...none, added: 2 }, prompts: { ...none, added: 1 } }, false)[0], "2 notes and 1 prompt will be added.");
  assert.equal(told({ notes: { ...none, added: 1 }, prompts: none }, true)[0], "Added 1 note.");
});

test("writes into a folder that is there, beside other files", async () => {
  const files = new Map([["/h/a.json", "old"]]);
  const disk = {
    async read(path) { if (path === "/h" || path === "C:\\h") throw new Error("Not a regular file"); return files.get(path) ?? null; },
    async write(path, text, expected) { assert.equal(files.get(path) ?? null, expected); files.set(path, text); },
  };
  assert.deepEqual(await store(disk, "/h", [{ name: "a", text: "new" }]), ["/h/a (2).json"]);
  assert.equal(files.get("/h/a.json"), "old");
  assert.deepEqual(await store(disk, "C:\\h", [{ name: "a", text: "w" }]), ["C:\\h\\a.json"]);
  await assert.rejects(store(disk, "/nope", [{ name: "a", text: "" }]), /no folder/);
  await assert.rejects(store(disk, "x", [{ name: "a", text: "" }]), /whole path/);
  assert.equal(typedPath(' "C:\\a b\\x.json" ', "/h"), "C:\\a b\\x.json");
  assert.equal(typedPath("~/x", "/h"), "/h/x");
  assert.equal(typedPath("~\\x", "C:\\h"), "C:\\h\\x");
  assert.equal(joined("C:\\", "x"), "C:\\x");
});
