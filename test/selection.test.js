import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { selectedText, copiedText, webAddress } from "../mods/file-transfer-menu/selection.js";
import { pathsIn, firstPath } from "../mods/file-transfer/transfer.js";

const row = (text, wrapped = false) => ({ wrapped, cells: [...text].map((c) => ({ text: c === " " ? "" : c, wide: c === "日" })) });

test("reads the selected cells, in either direction and over wrapped rows", () => {
  const all = [row("see src/a b.js now"), row("/srv/日x/lo", true), row("ng.txt end")];
  const read = (from, count) => ({ rows: all.slice(from, from + count) });
  const at = (a, b, c, d) => ({ start: { row: a, col: b }, end: { row: c, col: d } });
  assert.equal(selectedText(at(0, 4, 0, 13), read), "src/a b.js");
  assert.equal(selectedText(at(0, 13, 0, 4), read), "src/a b.js");
  // The wide sign takes columns 5 and 6.
  assert.equal(selectedText(at(1, 7, 1, 7), read), "x");
  assert.equal(selectedText(at(1, 0, 2, 5), read), "/srv/日x/long.txt");
  assert.equal(selectedText(null, read), "");
  assert.equal(selectedText(at(0, 0, 5000, 0), read), "");
  assert.equal(selectedText(at(0, 0, 0, 3), () => null), "");
});

test("takes copied text only if it is on the screen", () => {
  const screen = [row("│ Look: http://192.168.1.2:8088/pro │"), row("│ ba/ and `src/a.js` or the docs    │")];
  const same = (text, want = text) => assert.equal(copiedText(text, screen), want, text);
  same("http://192.168.1.2:8088/proba/");
  same("http://192.168.1.2:8088/pro\r\nba/\r\n", "http://192.168.1.2:8088/pro\nba/");
  same("`src/a.js`");
  same("src/a.js");
  for (const other of ["src/b.js", "https://a.pl/x", "a", "", undefined, "Look: ".repeat(1000)]) same(other, "");
  assert.equal(copiedText("src/a.js", []), "");
  // Only the text of a link is there: the address may be an old one.
  same("[the docs](https://a.pl/x)", "");
  same("the docs https://a.pl/x", "");
  // Two rows are one word only where the first is full.
  const rows = [row("  open src/"), row("  report.txt and much more after it, up to the end"), row("  see /srv/very/long/folder/that/goes/on/and/on/to-"), row("  morrow.txt")];
  assert.equal(copiedText("src/report.txt", rows), "");
  assert.equal(copiedText("open src/\nreport.txt", rows), "open src/\nreport.txt");
  assert.equal(copiedText("/srv/very/long/folder/that/goes/on/and/on/to-morrow.txt", rows), "/srv/very/long/folder/that/goes/on/and/on/to-morrow.txt");
});

test("finds the web address in what programs print", () => {
  for (const [text, url] of [
    ["http://192.168.10.149:8080/.", "http://192.168.10.149:8080/"], ["http://192.168.10.149:8080/", "http://192.168.10.149:8080/"],
    ["see https://a.pl/x?q=1&b=2#c, or", "https://a.pl/x?q=1&b=2#c"], ["(https://a.pl/x)", "https://a.pl/x"], ["https://a.pl/x_(y)", "https://a.pl/x_(y)"],
    ["[docs](https://a.pl/x).", "https://a.pl/x"], ["[https://a.pl](https://a.pl)", "https://a.pl"], ["**`https://a.pl`**", "https://a.pl"], ["http://[::1]:80", "http://[::1]:80"],
    ["https://a.pl/very/lo\n  ng/path", "https://a.pl/very/long/path"], ["https://a.pl/x.\nNext", "https://a.pl/x"], ["https://a.pl/x\nand more", "https://a.pl/x"], ["https://a.pl\nhttps://b.pl", "https://a.pl"],
    ["localhost:3000", "http://localhost:3000"], ["`192.168.1.2:80/a`.", "http://192.168.1.2:80/a"], ["192.168.10.149:8080.", "http://192.168.10.149:8080"], ["www.a.pl", "http://www.a.pl"],
    ["src/app.js:12", null], ["file:///etc/passwd", null], ["javascript:alert(1)", null], ["http://", null], ["1.2.3.4", null], ["localhost:3000 is up", null], ["", null],
  ]) assert.equal(webAddress(text), url, text);
});

test("finds the path in what programs print", () => {
  for (const [text, path] of [
    ["src/a.js", "src/a.js"], ["`src/a.js`,", "src/a.js"], ["(src/a.js)", "src/a.js"], ["src/a.js.", "src/a.js"], ["src/a.js:12:5", "src/a.js"], ["src/a.js:12:", "src/a.js"],
    ["src/a.js:3-9", "src/a.js"], ["src/a.js(3,9)", "src/a.js"], ["src/a.js#L3-L9", "src/a.js"], ["● Update(src/a.js)", "src/a.js"], ["[a](src/a.js#L3)", "src/a.js"],
    ["@src/a.js", "src/a.js"], ["b/src/a.js", "src/a.js"], ["file:///srv/a%20b.md", "/srv/a b.md"], ["/srv/very/lo\n  ng.md", "/srv/very/long.md"], ["/srv/my\n  file.md", "/srv/my file.md"],
    ["Copy (1).pdf", "Copy (1).pdf"], ["app/[id]/page.js", "app/[id]/page.js"], ["'it (1)'", "it (1)"],
  ]) assert.ok(pathsIn(text, false).includes(path), `${text}: ${JSON.stringify(pathsIn(text, false))}`);
  assert.equal(pathsIn("a:12", false)[0], "a:12");
  assert.deepEqual(pathsIn(" \n ", false), []);
  assert.deepEqual(pathsIn("a\u001bb", false), []);
  assert.ok(pathsIn("file:///C:/x/a.md", true).includes("C:/x/a.md"));
  assert.ok(pathsIn("/c/x/a.md", true).includes("c:/x/a.md"));
  assert.ok(pathsIn("C:\\x\\a.md:7", true).includes("C:\\x\\a.md"));
});

const exec = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, (e, stdout, stderr) => (e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr }))));
const pwsh = await exec("pwsh", ["-v"]).then(() => true, () => false);
for (const windows of [false, true])
  test(`takes the first path that is there${windows ? " (PowerShell)" : ""}`, { skip: windows ? !pwsh : process.platform === "win32" }, async () => {
    const dir = fs.realpathSync.native(fs.mkdtempSync(join(os.tmpdir(), "hf-find-")));
    try {
      fs.mkdirSync(join(dir, "sub"));
      const file = join(dir, "it's ż $x.md");
      fs.writeFileSync(file, "x");
      const host = { windows, exec: (cmd, args) => exec(cmd === "powershell" ? "pwsh" : cmd, args) };
      assert.deepEqual(await firstPath(host, null, [join(dir, "no"), file, join(dir, "sub")]), { kind: "file", path: file });
      assert.deepEqual(await firstPath(host, null, [join(dir, "sub"), file]), { kind: "folder", path: join(dir, "sub") });
      assert.equal(await firstPath(host, null, [join(dir, "no")]), null);
      assert.equal(await firstPath(host, null, []), null);
    } finally { fs.rmSync(dir, { recursive: true }); }
  });
