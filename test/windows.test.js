// The PowerShell side of a window on Windows itself, run by PowerShell 7 on Linux or macOS
// (or on Windows). Skipped where there is no `pwsh`.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { listFolder, whatIs, suggest, rename, remove, countIn, makeFolder, looksLikeText, copyHere, readStart, readText, addressPath, parentOf, nameStart } from "../mods/file-transfer/transfer.js";

const skip = spawnSync("pwsh", ["-v"]).status !== 0 && "no pwsh";
// The temporary folder can have a short name, like RUNNER~1.
const root = fs.realpathSync.native(fs.mkdtempSync(join(os.tmpdir(), "hf-win-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));
// Off Windows only / separates names, so the \ this code puts into paths is changed back.
const native = (script) => (process.platform === "win32" ? script : script.replaceAll(/'(\/[^']*(?:''[^']*)*)'/g, (path) => path.replaceAll("\\", "/")));
const host = { windows: true, exec: (_cmd, args) => new Promise((resolve) =>
  execFile("pwsh", [...args.slice(0, -1), native(args.at(-1))], (e, stdout, stderr) => resolve({ code: e?.code ?? 0, stdout, stderr }))) };

test("Windows paths typed as an address, and their parents", () => {
  for (const [typed, path] of [['"D:\\a b"', "D:\\a b"], ["src", "C:\\w\\src"], ["~\\x", "x"], ["~", ""], ["c:/x", "c:/x"], ["\\\\nas\\s", "\\\\nas\\s"], ["D:", "D:"]])
    assert.equal(addressPath(typed, "C:\\w", true), path, typed);
  for (const [path, parent] of [["C:\\", null], ["C:\\a", "C:\\"], ["C:\\a\\b", "C:\\a"], ["\\\\nas\\s", null], ["\\\\nas\\s\\x", "\\\\nas\\s"]])
    assert.equal(parentOf(path, true), parent, path);
  for (const [path, parent] of [["/", null], ["/a", "/"], ["/a/b", "/a"], ["/a\\b", "/"]]) assert.equal(parentOf(path, false), parent, path);
  assert.equal(nameStart("C:\\a/b", true), 5);
});

test("counts, and never deletes the home folder or Windows", { skip }, async () => {
  const d = join(root, "count [x] it's");
  fs.mkdirSync(join(d, "a/b"), { recursive: true });
  fs.writeFileSync(join(d, "a/b/c.txt"), "x");
  assert.equal(await countIn(host, null, [d]), 3);
  assert.equal(await countIn(host, null, [join(d, "gone")]), null);
  if (process.platform !== "win32") return;
  // Only what cannot be deleted anyway while it is in use, should this ever fail.
  for (const p of ["C:\\", process.env.SystemRoot, process.env.ProgramFiles]) await assert.rejects(remove(host, null, [p], false), /Nothing was deleted/, p);
  // As files, of which a folder is none.
  for (const p of [os.homedir(), "C:\\Users", os.homedir().toUpperCase()]) await assert.rejects(remove(host, null, [p], false), /Nothing was deleted/, p);
});

test("lists, finds and suggests", { skip }, async () => {
  const d = join(root, "list [x] it's");
  for (const n of ["Docs", "data"]) fs.mkdirSync(join(d, n), { recursive: true });
  for (const n of ["dump ż’s.sql", ".env", "notes.md"]) fs.writeFileSync(join(d, n), "12345");
  fs.utimesSync(join(d, "notes.md"), 1e9, 1e9);
  const { path, entries } = await listFolder(host, null, d + "/data/../");
  assert.equal(path, d);
  assert.deepEqual(entries.map((e) => e.kind + e.name), ["ddata", "dDocs", "f.env", "fdump ż’s.sql", "fnotes.md"]);
  assert.deepEqual(entries.at(-1), { kind: "f", name: "notes.md", size: 5, modified: 1e9 });
  assert.equal((await listFolder(host, null, null)).path, fs.realpathSync(os.homedir()));
  await assert.rejects(listFolder(host, null, join(d, "missing")), (e) => /missing/.test(e.message) && !/\n|At line/.test(e.message));
  assert.deepEqual((await suggest(host, null, d, "D")).map((e) => e.name), ["data", "Docs", "dump ż’s.sql"]);
  assert.deepEqual((await suggest(host, null, d, "")).map((e) => e.name), ["data", "Docs", "dump ż’s.sql", "notes.md"]);
  for (const [n, what] of [["Docs", "folder"], [".env", "file"], ["no", "none"]]) assert.equal(await whatIs(host, null, join(d, n)), what);
});

test("renames, copies and deletes", { skip }, async () => {
  const d = join(root, "change");
  fs.mkdirSync(join(d, "dir/.git"), { recursive: true });
  fs.mkdirSync(join(d, "keep"));
  for (const n of ["a it's.txt", "b.txt", "keep/x", "dir/.git/object"]) fs.writeFileSync(join(d, n), n);
  fs.chmodSync(join(d, "dir/.git/object"), 0o444);
  fs.symlinkSync(join(d, "keep"), join(d, "dir/link"));
  fs.symlinkSync(join(d, "keep"), join(d, "link"));
  await rename(host, null, d, "a it's.txt", "c.txt");
  await rename(host, null, d, "dir", "dir [2]");
  await assert.rejects(rename(host, null, d, "c.txt", "b.txt"), /a file with this name/);
  await assert.rejects(rename(host, null, d, "c.txt", "keep"), /a folder with this name/);
  await assert.rejects(rename(host, null, d, "c.txt", "con"), /Windows/);
  await makeFolder(host, null, d, "new [1] it's");
  await assert.rejects(makeFolder(host, null, d, "c.txt"), /already taken/);
  await remove(host, null, [join(d, "new [1] it's")], true);
  await copyHere(host, join(d, "c.txt"), join(d, "copy"));
  const start = await readStart(host, null, join(d, "copy"), 4);
  assert.deepEqual([start.size, start.bytes.toString()], [10, "a it"]);
  assert.equal((await readStart(host, null, join(d, "copy"), 400)).bytes.toString(), "a it's.txt");
  assert.equal(fs.readFileSync(join(d, "copy"), "utf8"), "a it's.txt");
  fs.writeFileSync(join(d, "bin"), "\r\nżółw 😀\r\n\n");
  assert.deepEqual(await readText(host, null, join(d, "bin"), 400), { size: 17, text: "\r\nżółw 😀\r\n\n" });
  assert.deepEqual(await readText(host, null, join(d, "bin"), 3), { size: 17, text: "\r\n\ufffd" });
  fs.writeFileSync(join(d, "bin"), "a\0b");
  assert.deepEqual([await looksLikeText(host, null, join(d, "bin")), await looksLikeText(host, null, join(d, "copy"))], [false, true]);
  await remove(host, null, [join(d, "bin"), join(d, "copy")], false);
  await remove(host, null, [join(d, "dir [2]")], true);
  await remove(host, null, [join(d, "link")], true);
  assert.deepEqual(fs.readdirSync(d).sort(), ["b.txt", "c.txt", "keep"]);
  assert.deepEqual(fs.readdirSync(join(d, "keep")), ["x"]);
});
