// Real df and du here; the PowerShell side with PowerShell 7, skipped where there is no `pwsh`.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { diskOf, disksOf, measure, inside, parseDf, sizeText, isLow } from "../mods/herdr-files-disk/disk.js";

const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), "hf-disk-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, (e, stdout, stderr) => resolve({ code: e?.code ?? 0, stdout, stderr })));
const unix = { windows: false, exec: run }, windows = { windows: true, exec: (_cmd, args) => run("pwsh", args) };
const noPwsh = spawnSync("pwsh", ["-v"]).status !== 0 && "no pwsh";

const d = join(root, "it's ż [1]");
fs.mkdirSync(join(d, "big/deep/1/2/3"), { recursive: true });
fs.mkdirSync(join(d, ".small"));
fs.writeFileSync(join(d, "big/deep/a"), Buffer.alloc(3 << 20, 1));
fs.writeFileSync(join(d, ".small/b"), Buffer.alloc(1 << 20, 1));
fs.writeFileSync(join(d, "here"), Buffer.alloc(2 << 20, 1));
// Counted once, where it is.
fs.symlinkSync(join(d, "big"), join(d, "link"));

test("reads df, also with odd names and reserved space", async () => {
  const G = 1024 ** 3;
  const df = `Filesystem 1024-blocks Used Available Capacity Mounted on
/dev/sda1 41943040 20971520 10485760 67% /
tmpfs 1000 0 1000 0% /run
//nas/my files 41943040 20971520 -5 100% /mnt/a b
/dev/loop3 1000 1000 0 100% /snap/core/1
/dev/sda1 41943040 20971520 10485760 67% /srv/same
proc 0 0 0 - /proc
`;
  assert.deepEqual(parseDf(df)[0], { device: "/dev/sda1", name: "/", free: 10 * G, total: 40 * G });
  const disks = await disksOf({ exec: async () => ({ code: 0, stdout: df, stderr: "" }) }, null);
  assert.deepEqual(disks.map((d) => [d.name, d.free]), [["/", 10 * G], ["/mnt/a b", 0]]);
  assert.deepEqual([[5, 40], [15, 40], [60, 1000]].map(([free, total]) => isLow({ free: free * G, total: total * G })), [false, false, false]);
  assert.equal(isLow({ free: 3 * G, total: 40 * G }), true);
  assert.equal(sizeText(1536), "1.5 KB");
});

for (const [name, host, skip] of [["du", unix, false], ["PowerShell", windows, noPwsh]])
  test(`measures a folder with ${name}`, { skip }, async () => {
    const MB = 1 << 20, near = (n, mb) => assert.ok(n >= mb * MB && n < (mb + 0.1) * MB, `${n} is not ${mb} MB`);
    const r = await measure(host, null, `${d}/big/..`);
    assert.equal(r.path, d);
    const top = inside(r, "");
    assert.deepEqual(top.folders.map((f) => f.name), ["big", ".small"]);
    near(top.folders[0].size, 3); near(top.folders[1].size, 1); near(top.files, 2); near(top.size, 6);
    near(inside(r, "big").folders[0].size, 3);
    near(inside(r, "big/deep").files, 3);
    assert.deepEqual(inside(r, "big/deep/1").folders.map((f) => f.name), ["2"]);
    assert.equal(inside(r, "big/deep/1/2"), null);
    assert.deepEqual([r.partial, r.cut], [false, false]);
    const disk = await diskOf(host, null, d);
    assert.ok(disk.total > disk.free && disk.free > 0);
    assert.ok((await disksOf(host, null)).some((d) => d.name === "/" && d.total));
    await assert.rejects(measure(host, null, join(d, "missing")));
  });
