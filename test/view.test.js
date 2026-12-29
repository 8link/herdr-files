// What the viewer tells about files, with real files on this computer.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { viewKind, fileType, language, textOf, imageSize, look, TEXT_LIMIT, UTF16_LIMIT, IMAGE_LIMIT } from "../mods/file-transfer/view.js";
import { readStart, readText, opensAsIs } from "../mods/file-transfer/transfer.js";

const root = fs.mkdtempSync(join(os.tmpdir(), "hf-view-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const host = { windows: false, exec: (cmd, args) => new Promise((resolve) =>
  execFile(cmd, args, { maxBuffer: 8 * 1024 * 1024 }, (e, stdout, stderr) => resolve({ code: e?.code ?? 0, stdout, stderr }))) };
const file = (name, content) => { const path = join(root, name); fs.writeFileSync(path, content); return path; };

const bytes = (length, parts) => { const b = Buffer.alloc(length); for (const [at, part] of parts) Buffer.from(part).copy(b, at); return b; };
const png = (w, h) => { const b = bytes(64, [[0, [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]], [12, "IHDR"]]); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
// A JPEG's start: an optional note on how to turn it, padding, then its size.
const jpeg = (w, h, { turn, little = true, padding = 0 } = {}) => {
  const parts = [Buffer.from([0xff, 0xd8])];
  const block = (mark, data) => { const b = Buffer.alloc(4); b.writeUInt16BE(0xff00 | mark); b.writeUInt16BE(data.length + 2, 2); parts.push(b, data); };
  if (turn) {
    const d = Buffer.alloc(32), n16 = (v, at) => (little ? d.writeUInt16LE(v, at) : d.writeUInt16BE(v, at)), n32 = (v, at) => (little ? d.writeUInt32LE(v, at) : d.writeUInt32BE(v, at));
    d.write("Exif\0\0"); d.write(little ? "II" : "MM", 6); n16(42, 8); n32(8, 10); n16(1, 14); n16(0x112, 16); n16(3, 18); n32(1, 20); n16(turn, 24);
    block(0xe1, d);
  }
  for (; padding > 0; padding -= 65000) block(0xe2, Buffer.alloc(65000));
  const size = Buffer.alloc(15); size[0] = 8; size.writeUInt16BE(h, 1); size.writeUInt16BE(w, 3);
  block(0xc2, size);
  parts.push(Buffer.alloc(40));
  return Buffer.concat(parts);
};

test("knows which files it can show", () => {
  for (const name of ["a.png", "A.JPG", "b.jpeg", "c.gif", "d.bmp"]) assert.equal(viewKind(name), "image", name);
  assert.equal(viewKind("README.md"), "markdown");
  for (const name of ["a.txt", "x.log", "app.js", "Makefile", ".env", "page.html", "i.svg"]) assert.equal(viewKind(name), "text", name);
  for (const name of ["a.pdf", "b.docx", "c.mp4", "d.heic"]) assert.equal(viewKind(name), null, name);
  assert.deepEqual(["a.ts", "a.py", "a.txt", "Makefile"].map(language), ["js", "py", "", ""]);
});

test("reads the size of images", () => {
  const be = (n) => [n >> 8, n & 255], le = (n) => [n & 255, n >> 8];
  assert.deepEqual(imageSize(png(1600, 70000)), { width: 1600, height: 70000 });
  assert.deepEqual(imageSize(bytes(40, [[0, "GIF89a"], [6, [...le(300), ...le(20)]]])), { width: 300, height: 20 });
  assert.deepEqual(imageSize(bytes(60, [[0, "BM"], [14, [40]], [18, [...le(640), 0, 0]], [22, [0x20, 0xfe, 0xff, 0xff]]])), { width: 640, height: 480 });
  assert.deepEqual(imageSize(bytes(60, [[0, "RIFF"], [8, "WEBPVP8 "], [26, [...le(500), ...le(400)]]])), { width: 500, height: 400 });
  assert.deepEqual(imageSize(bytes(60, [[0, "RIFF"], [8, "WEBPVP8X"], [24, [...le(499), 0, ...le(399), 0]]])), { width: 500, height: 400 });
  assert.deepEqual(imageSize(jpeg(800, 600)), { width: 800, height: 600 });
  assert.deepEqual(imageSize(jpeg(800, 600, { turn: 3 })), { width: 800, height: 600 });
  for (const little of [true, false]) assert.deepEqual(imageSize(jpeg(800, 600, { turn: 6, little })), { width: 600, height: 800 });
  assert.equal(imageSize(jpeg(800, 600, { padding: 200000 }).subarray(0, 100000)), "more");
  for (const wrong of ["", "nope", "x".repeat(100)]) assert.equal(imageSize(Buffer.from(wrong)), null);
  assert.equal(imageSize(png(0, 5)), null);
  assert.equal(imageSize(bytes(60, [[0, [0xff, 0xd8, 0, 0]]])), null);
});

test("tells text from other files, and cuts it at a line", () => {
  assert.equal(textOf("\ufeffzażółć\n", false), "zażółć\n");
  assert.equal(textOf("A\0B", false), null);
  assert.equal(textOf("one\ntwo \ufffd", true), "one\n");
  assert.equal(textOf("no line end", true), "no line en");
  assert.equal(textOf("", false), "");
});

test("reads the text a file starts with", async () => {
  const path = file("it's $t.txt", "\r\nzażółć 😀\r\n\n");
  assert.deepEqual(await readText(host, null, path, 100), { size: 20, text: "\r\nzażółć 😀\r\n\n" });
  assert.deepEqual(await readText(host, null, path, 4), { size: 20, text: "\r\nza" });
  assert.deepEqual(await readText(host, null, file("none.txt", ""), 100), { size: 0, text: "" });
  await assert.rejects(readText(host, null, join(root, "missing"), 10), /missing/);
});

test("reads the start of a file, and its whole size", async () => {
  const path = file("it's -n $x.bin", Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
  const { size, bytes } = await readStart(host, null, path, 300);
  assert.equal(size, 1000);
  assert.deepEqual([...bytes], Array.from({ length: 300 }, (_, i) => i % 256));
  assert.equal((await readStart(host, null, path, 5000)).bytes.length, 1000);
  assert.deepEqual(await readStart(host, null, file("empty", ""), 10).then((r) => [r.size, r.bytes.length]), [0, 0]);
  await assert.rejects(readStart(host, null, join(root, "missing"), 10), /missing/);
});

test("tells what to show, or why it can't", async () => {
  const at = (name, content) => look(host, null, file(name, content), name);
  assert.deepEqual(await at("a.md", "# Hi\n"), { kind: "markdown", size: 5, text: "# Hi\n", cut: false });
  const long = await at("long.txt", "żółw\n".repeat(300000));
  assert.ok(long.cut === TEXT_LIMIT && long.text.endsWith("żółw\n") && Buffer.byteLength(long.text) > TEXT_LIMIT - 10);
  assert.equal(long.size, 300000 * 8);
  // As Notepad saves "Unicode", with halves of a pair at the edges it is converted in.
  const wide = "\ufeff" + "x" + "zażółć 😀\r\n".repeat(9000);
  assert.deepEqual(await at("wide.txt", Buffer.from(wide, "utf16le")), { kind: "text", size: wide.length * 2, text: wide.slice(1), cut: false });
  const wider = await at("wider.txt", Buffer.from(wide.repeat(2), "utf16le"));
  assert.ok(wider.cut === UTF16_LIMIT && wider.text.endsWith("😀\r\n") && wider.text.length > UTF16_LIMIT / 2 - 20);
  assert.deepEqual((await at("odd.txt", Buffer.from([0xbf, 0xf3, 10]))).text, "\ufffd\ufffd\n");
  assert.deepEqual(await at("a.png", png(30, 20)), { kind: "image", size: 64, image: { width: 30, height: 20 } });
  // A photo with a lot written before its size.
  assert.deepEqual((await at("big.jpg", jpeg(40, 30, { padding: 600000 }))).image, { width: 40, height: 30 });
  await assert.rejects(at("large.png", Buffer.concat([png(9, 9), Buffer.alloc(IMAGE_LIMIT)])), /too large/);
  await assert.rejects(at("fake.png", "hello"), /not an image/);
  await assert.rejects(at("data", Buffer.from([1, 0, 2])), /not text/);
  await assert.rejects(at("a.pdf", "%PDF"), /no viewer/);
});

test("tells by the name what a double-click does", () => {
  const type = (name, size) => { const { icon, opens } = fileType(name, size); return `${icon} ${opens}`; };
  for (const [name, expected] of Object.entries({
    "a.PNG": "image here", "a.tiff": "image app", "notes.md": "markdown here", "a.ts": "code here", "logo.svg": "code here", "a.txt": "file here", "x.log.1": "file here",
    ".bashrc": "file here", ".env.local": "file here", "Makefile": "file here", "a.pdf": "document app", "a.docx": "document app", "a.mp3": "audio app", "a.mp4": "video app",
    "a.tar.gz": "unsupported no", "x.log.1.gz": "unsupported no", "libc.so.6": "unsupported no", "run": "unknown maybe", "a.xyz": "unknown maybe",
  })) assert.equal(type(name), expected, name);
  assert.equal(type("a.jpg", IMAGE_LIMIT), "image here");
  assert.equal(type("a.jpg", IMAGE_LIMIT + 1), "image app");
  // As the viewer and Preview decide it.
  for (const name of "a.png a.md a.js a.txt a.json a.csv a.pdf a.mov a.wav a.heic a.zip a.exe a.odd LICENSE".split(" ")) {
    const { opens } = fileType(name);
    assert.equal(opens === "app", viewKind(name) === null, name);
    if (opens === "app") assert.ok(opensAsIs(name), name);
    if (opens === "no") assert.ok(!opensAsIs(name), name);
  }
});
