// Real scp through a throwaway sshd on localhost, with real `hc`.
// "The other machine" is this one, reached over that sshd.
// Needs Linux or macOS with sshd, ssh-keygen, scp and hc.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile, execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import { join } from "node:path";
import { parseTarget, baseName, joinPath, badLocalName, lastWords, listFolder, whatExists, findMachine, allowReplacing, freePaths, guestPaths, onWindowsDisk, rename, remove, countIn, makeFolder, opensAsIs, looksLikeText, previewName, previewFolder, openPreview, openPreviews, dropPreview, addressPath, projectFolder, whatIs, suggest, sortEntries, sizeText, dateText, transfer, carry, lies, machines, cancel, abandon } from "../mods/file-transfer/transfer.js";

const ON = "box";
let root, sshd, port, machine, host, slow = false, started = [];

const run = (cmd, args, options = {}) => new Promise((resolve, reject) =>
  execFile(cmd, args, { timeout: options.timeout, cwd: options.cwd, encoding: "utf8" }, (e, stdout, stderr) =>
    e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr })));
const stages = () => fs.readdirSync("/tmp").filter((n) => n.startsWith("herdr-files."));
let stagesBefore;

before(async () => {
  root = fs.mkdtempSync(join(os.tmpdir(), "hf-test-"));
  stagesBefore = stages();
  for (const k of ["host", "user"]) execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(root, k)]);
  fs.copyFileSync(join(root, "user.pub"), join(root, "authorized"));
  port = await new Promise((resolve) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  fs.writeFileSync(join(root, "sshd_config"), `Port ${port}\nListenAddress 127.0.0.1\nHostKey ${root}/host\nAuthorizedKeysFile ${root}/authorized\nStrictModes no\nPasswordAuthentication no\nPermitRootLogin prohibit-password\nPidFile none\nSubsystem sftp internal-sftp\n`);
  fs.writeFileSync(join(root, "ssh_config"), `Host *\n  IdentityFile ${root}/user\n  IdentitiesOnly yes\n  StrictHostKeyChecking no\n  UserKnownHostsFile ${root}/known\n`);
  sshd = spawn(process.env.SSHD ?? "/usr/sbin/sshd", ["-D", "-e", "-f", join(root, "sshd_config")], { stdio: ["ignore", "ignore", fs.openSync(join(root, "sshd.log"), "w")] });
  for (let i = 0; ; i++) {
    const up = await new Promise((r) => { const c = net.connect(port, "127.0.0.1", () => { c.destroy(); r(true); }).on("error", () => r(false)); });
    if (up) break;
    if (i > 50) throw new Error(fs.readFileSync(join(root, "sshd.log"), "utf8"));
    await new Promise((r) => setTimeout(r, 50));
  }
  host = {
    exec: (cmd, args, o) => run(cmd, args, o),
    hc: async (args) => {
      if (args[0] === "machine") return { code: 0, stderr: "", stdout: JSON.stringify({ machines: [{ name: ON, target: `${os.userInfo().username}@127.0.0.1:${port}`, via: false }, { name: "tube", target: "x", via: true }] }) };
      // Another machine is this one too.
      const away = args.indexOf("--on");
      if (away > 0) args = args.toSpliced(away, 2);
      const i = args.indexOf("scp");
      if (i > 0) args = [...args.slice(0, i + 1), "-F", join(root, "ssh_config"), ...(slow ? ["-l", "4000"] : []), ...args.slice(i + 1)];
      const r = await run("hc", args);
      if (args[0] === "run" && r.code === 0) started.push(JSON.parse(r.stdout).address);
      return r;
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    windows: false,
  };
  machine = await findMachine(host, ON);
});

after(async () => {
  sshd?.kill();
  const alive = JSON.stringify(JSON.parse((await run("hc", ["ls", "--all", "--json"])).stdout));
  for (const t of started) assert.ok(!alive.includes(`"address":"${t}"`), `terminal ${t} left behind`);
  assert.deepEqual(stages(), stagesBefore, "staging folders left behind");
  fs.rmSync(root, { recursive: true, force: true });
});

const folder = (name) => { const p = join(root, name); fs.mkdirSync(p, { recursive: true }); return p; };
const NAMES = ["plain.txt", "with space.txt", "zażółć 🐑.txt", "a'b\"c.txt", "$(touch pwned)`x`;&.txt", "star*[1]?.txt", "-rf", "back\\slash", "co:lon", ".hidden"];

test("addresses", () => {
  assert.deepEqual(parseTarget("vps"), { host: "vps", port: null });
  assert.deepEqual(parseTarget("root@1.2.3.4:2222"), { host: "root@1.2.3.4", port: "2222" });
  assert.deepEqual(parseTarget("ssh://demo@localhost:2222"), { host: "demo@localhost", port: "2222" });
  assert.deepEqual(parseTarget("me@fe80::1"), { host: "me@[fe80::1]", port: null });
  assert.deepEqual(parseTarget("me@[fe80::1]:22"), { host: "me@[fe80::1]", port: "22" });
  assert.throws(() => parseTarget("host:abc"));
});

test("names and paths", () => {
  assert.equal(baseName("C:\\a\\b.txt", true), "b.txt");
  assert.equal(baseName("/a/b\\c", false), "b\\c");
  assert.equal(joinPath("/", "a", false), "/a");
  assert.equal(joinPath("C:\\", "a", true), "C:\\a");
  for (const n of ["a:b", "a?", "con", "NUL.txt", "dot.", "a\\b"]) assert.ok(badLocalName(n, true), n);
  assert.equal(badLocalName("a:b", false), null);
  assert.equal(badLocalName("console.txt", true), null);
  assert.equal(lastWords("big.iso  12%  3MB  1.0MB/s 00:10 ETA\r\nscp: no space left\n"), "scp: no space left");
});

test("Windows paths become the WSL distribution's", async () => {
  const asked = [];
  const wsl = { wsl: "Ubuntu", exec: async (cmd, args) => {
    asked.push([cmd, ...args]);
    return args[2].startsWith("C:") ? { code: 0, stdout: "/mnt/c/a b.txt\n", stderr: "" } : { code: 1, stdout: "", stderr: "wslpath: no" };
  } };
  assert.deepEqual(await guestPaths(wsl, ["C:\\a b.txt", "\\\\?\\C:\\a b.txt", "\\\\wsl.localhost\\ubuntu\\home\\me\\ż.txt", "//wsl$/Ubuntu/x", "\\\\?\\UNC\\wsl.localhost\\Ubuntu\\y", "/home/me/z"]),
    ["/mnt/c/a b.txt", "/mnt/c/a b.txt", "/home/me/ż.txt", "/x", "/y", "/home/me/z"]);
  assert.deepEqual(asked, Array(2).fill(["wslpath", "-a", "-u", "C:\\a b.txt"]));
  await assert.rejects(guestPaths(wsl, ["\\\\wsl.localhost\\Debian\\x"]), /wslpath: no/);
});

test("knows Windows disks from the WSL distribution's own", async () => {
  const says = (stdout, code = 0) => onWindowsDisk({ exec: async (cmd, args) => { assert.deepEqual([cmd, ...args], ["wslpath", "-w", "/some/folder"]); return { code, stdout, stderr: "" }; } }, "/some/folder");
  for (const path of ["C:\\\n", "d:\\a b\n", "\\\\nas\\share\n"]) assert.equal(await says(path), true, path);
  for (const path of ["\\\\wsl.localhost\\Ubuntu\\home\n", "\\\\wsl$\\Ubuntu\\home\n"]) assert.equal(await says(path), false, path);
  assert.equal(await says("", 127), false);
  assert.equal(await onWindowsDisk({ exec: async () => { throw new Error("cannot run wslpath"); } }, "/x"), false);
});

test("only the first of two names that may be one file can replace it", () => {
  const files = ["/d/Report", "/d/report", "/d/other", "/d/ας", "/d/ασ"].map((to) => ({ to }));
  assert.deepEqual(allowReplacing(files, new Set(["/d/Report", "/d/report", "/d/ας", "/d/ασ"])).map((f) => f.replace), [true, false, false, true, false]);
});

test("a folder name keeps its trailing newline; names that aren't UTF-8 can't be picked", { skip: process.platform !== "linux" }, async () => {
  const d = folder("ends in newline\n");
  fs.writeFileSync(Buffer.concat([Buffer.from(d + "/bad-"), Buffer.from([0xff])]), "x");
  const r = await listFolder(host, ON, d);
  assert.equal(r.path, fs.realpathSync(d));
  assert.deepEqual(r.entries.map((e) => e.kind), ["o"]);
});

test("machines without SSH are refused", async () => {
  await assert.rejects(findMachine(host, "tube"), /--via/);
  await assert.rejects(findMachine(host, "nope"), /not in/);
});

test("sorts by name, date and size, folders first", () => {
  const e = (kind, name, size, modified) => ({ kind, name, size, modified });
  const list = [e("f", "b", 5, 30), e("d", "y", 4096, 10), e("o", "lost", null, null), e("f", "a", 5, 20), e("f", "c", 1, 40), e("d", "x", 9, 50)];
  const by = (what, descending) => sortEntries(list, what, descending).map((x) => x.name).join(" ");
  assert.equal(by("name", false), "x y a b c lost");
  assert.equal(by("name", true), "y x lost c b a");
  assert.equal(by("modified", false), "y x a b c lost");
  assert.equal(by("modified", true), "x y c b a lost");
  assert.equal(by("size", false), "x y c a b lost");
  assert.equal(by("size", true), "x y a b c lost");
  assert.equal(list[0].name, "b", "leaves the list itself alone");
});

test("sizes and dates as text", () => {
  assert.deepEqual([0, 999, 1000, 1536, 10 * 1024, 1023.9 * 1024, 5 * 1024 ** 3].map(sizeText), ["0 B", "999 B", "1.0 KB", "1.5 KB", "10 KB", "1.0 MB", "5.0 GB"]);
  assert.equal(dateText(new Date(2026, 0, 2, 3, 4).getTime() / 1000), "2026-01-02 03:04");
});

test("lists sizes and dates, also beside a dangling link", async () => {
  const d = folder("sizes");
  for (const [n, size] of [["a", 0], ["-", 5], ["two\nlines", 1234]]) { fs.writeFileSync(join(d, n), Buffer.alloc(size)); fs.utimesSync(join(d, n), 1e9 + size, 1e9 + size); }
  fs.symlinkSync("nowhere", join(d, "broken"));
  fs.symlinkSync("two\nlines", join(d, "link"));
  const { entries } = await listFolder(host, ON, d), of = (n) => { const e = entries.find((x) => x.name === n); return [e.kind, e.size, e.modified]; };
  assert.deepEqual(["a", "-", "two\nlines", "link", "broken"].map(of), [["f", 0, 1e9], ["f", 5, 1e9 + 5], ["f", 1234, 1e9 + 1234], ["f", 1234, 1e9 + 1234], ["o", null, null]]);
  assert.deepEqual((await listFolder(host, ON, folder("nothing here"))).entries, []);
});

test("lists odd names; links to folders are folders", async () => {
  const d = folder("list me");
  for (const n of NAMES) fs.writeFileSync(join(d, n), n);
  fs.mkdirSync(join(d, "sub"));
  fs.symlinkSync("sub", join(d, "link"));
  const r = await listFolder(host, ON, d);
  assert.equal(r.path, fs.realpathSync(d));
  assert.deepEqual(r.entries.filter((e) => e.kind === "f").map((e) => e.name).sort(), [...NAMES].sort());
  assert.deepEqual(r.entries.filter((e) => e.kind === "d").map((e) => e.name).sort(), ["link", "sub"]);
  await assert.rejects(listFolder(host, ON, join(d, "missing")));
});

for (const direction of ["send", "download"])
  test(`${direction}: odd names and binary content arrive intact`, async () => {
    const a = folder(`${direction} from [x] it's`), b = folder(`${direction} to $HOME *`);
    const data = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
    // Each file is its own connection, so three names per direction.
    const names = direction === "send" ? NAMES.slice(1, 5) : NAMES.slice(4, 8);
    const files = names.map((n) => { fs.writeFileSync(join(a, n), data); return { from: join(a, n), to: join(b, n), replace: false }; });
    const results = await transfer(host, machine, direction, files, {});
    assert.deepEqual(results, names.map(() => ({ ok: true })));
    assert.deepEqual(fs.readdirSync(b).sort(), [...names].sort());
    for (const n of names) assert.ok(fs.readFileSync(join(b, n)).equals(data), n);
  });

test("overwrites only when asked, and one failure does not stop the rest", async () => {
  const a = folder("ow-a"), b = folder("ow-b");
  for (const n of ["keep", "swap", "dir", "new"]) fs.writeFileSync(join(a, n), "new");
  fs.writeFileSync(join(b, "keep"), "old");
  fs.writeFileSync(join(b, "swap"), "old", { mode: 0o755 });
  fs.mkdirSync(join(b, "dir"));
  fs.writeFileSync(join(a, "secret"), "new", { mode: 0o644 });
  fs.writeFileSync(join(b, "secret"), "old");
  fs.chmodSync(join(b, "secret"), 0o4600);
  assert.deepEqual(await whatExists(host, ON, ["keep", "dir", "new"].map((n) => join(b, n))), ["file", "folder", "none"]);
  const r = await transfer(host, machine, "send", [["keep", false], ["swap", true], ["dir", true], ["missing", false], ["new", false], ["secret", true]]
    .map(([n, replace]) => ({ from: join(a, n), to: join(b, n), replace })), {});
  assert.deepEqual(r.map((x) => x.ok), [false, true, false, false, true, true]);
  assert.match(r[0].error, /already exists/);
  assert.match(r[2].error, /folder/);
  assert.match(r[3].error, /No such file/i);
  assert.equal(fs.readFileSync(join(b, "keep"), "utf8"), "old");
  assert.equal(fs.readFileSync(join(b, "swap"), "utf8"), "new");
  assert.equal(fs.statSync(join(b, "secret")).mode & 0o7777, 0o600, "private stays private, without setuid");
  assert.equal(fs.statSync(join(b, "swap")).mode & 0o777, 0o755);
  assert.deepEqual(fs.readdirSync(b).sort(), ["dir", "keep", "new", "secret", "swap"]);
  assert.deepEqual(fs.readdirSync(join(b, "dir")), []);
});

for (const [system, perl] of [["macOS", true], ["Alpine", false]]) test(`renames the same way without GNU mv (as on ${system})`, async () => {
  const bin = folder(`no-gnu-${system}`), a = folder(`${system}-a`), b = folder(`${system}-b`);
  // With perl, mv must not be used at all. Without it, a plain mv is, as BusyBox has.
  fs.writeFileSync(join(bin, "mv"), perl ? "#!/bin/sh\nexit 64\n" : `#!/bin/sh\n[ "$1" = --version ] && exit 1\nPATH=${process.env.PATH} exec mv "$@"\n`, { mode: 0o755 });
  if (!perl) for (const tool of ["sh", "stat", "chmod", "mktemp", "rm", "rmdir", "ln", "grep"]) fs.symlinkSync(execFileSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).trim(), join(bin, tool));
  const plain = { ...host, exec: (cmd, args, o) => run("/usr/bin/env", [`PATH=${bin}${perl ? `:${process.env.PATH}` : ""}`, cmd, ...args], o) };
  for (const n of ["keep", "swap", "dir", "new"]) fs.writeFileSync(join(a, n), "new");
  for (const n of ["keep", "swap"]) fs.writeFileSync(join(b, n), "old");
  fs.mkdirSync(join(b, "dir"));
  const r = await transfer(plain, machine, "download", [["keep", false], ["swap", true], ["dir", true], ["new", false]]
    .map(([n, replace]) => ({ from: join(a, n), to: join(b, n), replace })), {});
  assert.deepEqual(r.map((x) => x.ok), [false, true, false, true]);
  assert.deepEqual(["keep", "swap", "new"].map((n) => fs.readFileSync(join(b, n), "utf8")), ["old", "new", "new"]);
  assert.deepEqual(fs.readdirSync(b).sort(), ["dir", "keep", "new", "swap"]);
});

for (const perl of [false, true]) test(`renames files, folders and links, never onto another (${perl ? "perl" : "mv"})`, async () => {
  const d = folder(`rename-${perl}`), bin = folder(`rename-bin-${perl}`);
  if (perl) fs.writeFileSync(join(bin, "mv"), "#!/bin/sh\nexit 64\n", { mode: 0o755 });
  const h = { ...host, exec: (cmd, args, o) => run("/usr/bin/env", [`PATH=${bin}:${process.env.PATH}`, cmd, ...args], o) };
  for (const n of ["-a b", "keep"]) fs.writeFileSync(join(d, n), n);
  fs.mkdirSync(join(d, "dir"));
  fs.symlinkSync("keep", join(d, "link"));
  await rename(h, ON, d, "-a b", "it's ż");
  await rename(h, ON, d, "dir", "dir2");
  await rename(h, ON, d, "link", "link2");
  assert.equal(fs.readFileSync(join(d, "it's ż"), "utf8"), "-a b");
  assert.equal(fs.readlinkSync(join(d, "link2")), "keep");
  await assert.rejects(rename(h, ON, d, "it's ż", "keep"), /already exists/);
  await assert.rejects(rename(h, ON, d, "keep", "dir2"), /already exists/);
  await assert.rejects(rename(h, ON, d, "dir2", "keep"), /already exists/);
  for (const bad of ["", ".", "..", "a/b"]) await assert.rejects(rename(h, ON, d, "keep", bad), /invalid/);
  assert.deepEqual(fs.readdirSync(d).sort(), ["dir2", "it's ż", "keep", "link2"]);
});

// All in a folder, without going into links, which newer versions of Node do.
// The tar of macOS writes "ż" as two characters, which is the same name there.
const within = (d) => execFileSync("find", [d, "-print0"], { encoding: "utf8" }).normalize("NFC").split("\0").map((p) => p.slice(d.length)).sort();

for (const direction of ["send", "download"]) test(`${direction}: whole folders, new, merged and beside`, async () => {
  const a = folder(`tree-${direction}`), b = folder(`tree-to-${direction}`), src = join(a, "it's -ż [1]");
  const temporary = () => fs.readdirSync("/var/tmp").filter((n) => n.startsWith("herdr-files.")), before = temporary();
  fs.mkdirSync(join(src, "deep/empty"), { recursive: true });
  for (const n of ["-a b", ".hidden", "deep/new\nline", "deep/ż"]) fs.writeFileSync(join(src, n), n);
  fs.writeFileSync(join(src, "run"), "x", { mode: 0o755 });
  fs.chmodSync(join(src, "run"), 0o4755);
  fs.symlinkSync("../run", join(src, "deep/link"));
  fs.symlinkSync("..", join(src, "deep/loop"));
  const go = (to, replace, from = src) => transfer(host, machine, direction, [{ from, to, folder: true, replace }], {}, (_i, u) => states.push(u.state));
  let states = [];
  const to = join(b, "copy it's");
  assert.deepEqual(await go(to, false), [{ ok: true }]);
  assert.deepEqual([...new Set(states)], ["packing", "copying", "unpacking", "done"]);
  assert.deepEqual(within(to), within(src));
  assert.equal(fs.readFileSync(join(to, "deep/ż"), "utf8"), "deep/ż");
  assert.equal(fs.readlinkSync(join(to, "deep/link")), "../run");
  assert.equal(fs.statSync(join(to, "run")).mode & 0o7777, 0o755, "runs, but is not setuid");
  // Again: not over it, unless asked, and then what else is there stays.
  fs.writeFileSync(join(to, "mine"), "mine");
  fs.chmodSync(join(to, "mine"), 0o4755);
  fs.writeFileSync(join(to, "-a b"), "old");
  fs.chmodSync(to, 0o700);
  assert.match((await go(to, false))[0].error, /already exists/);
  assert.equal(fs.readFileSync(join(to, "-a b"), "utf8"), "old");
  assert.deepEqual(await go(to, true), [{ ok: true }]);
  assert.equal(fs.readFileSync(join(to, "-a b"), "utf8"), "-a b");
  assert.deepEqual([fs.statSync(join(to, "mine")).mode & 0o7777, fs.statSync(to).mode & 0o777], [0o4755, 0o700]);
  assert.equal((await go(join(b, "none"), false, join(a, "missing")))[0].ok, false);
  assert.deepEqual(fs.readdirSync(b), ["copy it's"]);
  assert.deepEqual(temporary(), before);
});

test("finds free names beside taken ones", async () => {
  const d = folder("free");
  for (const n of ["a.txt", "a (2).txt", "b.tar.gz", ".env"]) fs.writeFileSync(join(d, n), "");
  fs.mkdirSync(join(d, "v1.2"));
  const files = [["a.txt"], ["b.tar.gz"], [".env"], ["v1.2", true], ["A.txt"]].map(([n, folder]) => ({ to: join(d, n), folder }));
  assert.deepEqual((await freePaths(host, ON, files)).map((p) => p.slice(d.length + 1)), ["a (3).txt", "b (2).tar.gz", ".env (2)", "v1.2 (2)", fs.existsSync(join(d, "B.TAR.GZ")) ? "A (4).txt" : "A (2).txt"]);
});

test("makes folders, never over something else", async () => {
  const d = folder("make");
  await makeFolder(host, ON, d, "-a it's ż");
  assert.ok(fs.statSync(join(d, "-a it's ż")).isDirectory());
  fs.symlinkSync("/nowhere", join(d, "dead"));
  for (const n of ["-a it's ż", "dead"]) await assert.rejects(makeFolder(host, ON, d, n), /already taken/);
  for (const n of ["", "a/b", ".."]) await assert.rejects(makeFolder(host, ON, d, n), /invalid/);
});

test("deletes only what it is given; of links only the link", async () => {
  const d = folder("delete");
  for (const n of [...NAMES, "star.txt"]) fs.writeFileSync(join(d, n), n);
  fs.mkdirSync(join(d, "full/deep"), { recursive: true });
  fs.writeFileSync(join(d, "full/deep/x"), "x");
  fs.symlinkSync("full", join(d, "link"));
  await remove(host, ON, NAMES.map((n) => join(d, n)), false);
  assert.deepEqual(fs.readdirSync(d).sort(), ["full", "link", "star.txt"]);
  await remove(host, ON, [join(d, "link")], true);
  assert.ok(fs.existsSync(join(d, "full/deep/x")));
  await assert.rejects(remove(host, ON, [join(d, "full")], false));
  assert.ok(fs.existsSync(join(d, "full/deep/x")), "a folder is not deleted as a file");
  await remove(host, ON, [join(d, "full")], true);
  assert.deepEqual(fs.readdirSync(d), ["star.txt"]);
});

test("counts what a folder holds, to ask before it is deleted", async () => {
  const d = folder("count [x] it's");
  assert.equal(await countIn(host, null, [d]), 0);
  fs.mkdirSync(join(d, "a/b"), { recursive: true });
  fs.writeFileSync(join(d, "a/b/two\nlines"), "x");
  fs.symlinkSync("/usr", join(d, "link"));
  for (const on of [null, ON]) {
    assert.equal(await countIn(host, on, [d]), 4);
    assert.equal(await countIn(host, on, [join(d, "a"), join(d, "link")]), 2);
  }
  assert.equal(await countIn(host, null, [join(d, "gone")]), null);
});

test("never deletes the home folder, the system, or what holds them", async () => {
  // With a home folder of its own and an rm that only says it was called, so a mistake here harms nothing.
  const d = folder("keep"), bin = join(d, "bin"), home = join(d, "people/me"), log = join(d, "log");
  fs.mkdirSync(join(home, "stuff"), { recursive: true });
  fs.mkdirSync(bin);
  fs.symlinkSync("people", join(d, "link"));
  fs.writeFileSync(join(bin, "rm"), `#!/bin/sh\n[ "$1" = --help ] || printf '%s\\n' "$@" >> '${log}'\n`, { mode: 0o755 });
  const safe = { ...host, exec: (cmd, args) => run("env", [`HOME=${home}`, `PATH=${bin}:${process.env.PATH}`, cmd, ...args]) };
  for (const p of [home, join(d, "people"), d, "/", "/usr", "/etc", "/bin", "/tmp", "/home", "", "."]) {
    await assert.rejects(remove(safe, null, [join(home, "stuff"), p], true), /Nothing was deleted/, p);
    assert.ok(!fs.existsSync(log), p);
  }
  await remove(safe, null, [join(home, "stuff"), join(d, "link")], true);
  assert.match(fs.readFileSync(log, "utf8"), /people\/me\/stuff\n.*link\n$/);
});

test("previews never run programs", () => {
  for (const n of ["a.exe", "a.pdf.EXE", "a.jnlp", "x.desktop", "a.sh", "a.html", "a.svg", "Makefile", ".pdf", "pdf", "a.pdf ", "a.pdf."]) {
    assert.equal(opensAsIs(n), false, n);
    for (const windows of [true, false]) assert.match(previewName(n, windows), /\.txt$/, n);
  }
  for (const n of ["a.PDF", "photo one.jpg", "notes.md"]) assert.equal(opensAsIs(n), true, n);
  assert.equal(previewName("a:b?.txt", false), "a:b?.txt");
  for (const [from, to] of [["a:b?.txt", "a_b_.txt"], ["con.txt", "_con.txt"], ["com¹.pdf", "_com¹.pdf"], ["x.exe. ", "x.exe_.txt"], ["ż.pdf", "ż.pdf"]]) {
    assert.equal(previewName(from, true), to);
    assert.equal(badLocalName(to, true), null);
  }
});

test("tells text from binary files", async () => {
  const d = folder("sniff");
  for (const [n, data, text] of [["empty", "", true], ["-ż it's", "zażółć\n", true], ["elf", "\x7fELF\0\0", false]]) {
    fs.writeFileSync(join(d, n), data);
    assert.equal(await looksLikeText(host, ON, join(d, n)), text, n);
  }
  await assert.rejects(looksLikeText(host, ON, join(d, "missing")));
});

test("a relative folder is in the home folder, whatever CDPATH says", async () => {
  const home = folder("cd home"), other = folder("cd other");
  for (const p of [home, other]) fs.mkdirSync(join(p, "work"));
  const h = { ...host, exec: (cmd, args, o) => run("/usr/bin/env", [`HOME=${home}`, `CDPATH=${other}`, cmd, ...args], { ...o, cwd: other }) };
  assert.equal((await listFolder(h, null, "work")).path, fs.realpathSync(join(home, "work")));
});

test("addresses typed or pasted", () => {
  for (const [typed, path] of [["/srv/a b", "/srv/a b"], [" '/srv/a b'\n", "/srv/a b"], ["src", "/work/src"], ["../x", "/work/../x"], ["~", ""], ["~/docs", "docs"], ["~x", "/work/~x"], ['"', '/work/"']])
    assert.equal(addressPath(typed, "/work"), path, typed);
});

test("the project folder is the git checkout's top", async () => {
  const d = fs.realpathSync(folder("repo"));
  fs.mkdirSync(join(d, "a/b"), { recursive: true });
  assert.equal(await projectFolder(host, ON, join(d, "a/b")), join(d, "a/b"));
  execFileSync("git", ["init", "-q", d]);
  assert.equal(await projectFolder(host, ON, join(d, "a/b")), d);
  assert.equal(await projectFolder(host, ON, join(d, "missing")), join(d, "missing"));
});

test("finds what an address names, and suggests names", async () => {
  const d = folder("address"), names = async (start) => (await suggest(host, ON, d, start)).map((e) => e.kind + e.name);
  for (const n of ["Docs", "data", ".git"]) fs.mkdirSync(join(d, n));
  for (const n of ["dump it's.sql", "a*b", "axb", "back\\slash", ".env", "[x]", "new\nline"]) fs.writeFileSync(join(d, n), "");
  fs.symlinkSync(join(d, "Docs"), join(d, "dlink"));
  fs.symlinkSync("/nowhere", join(d, "dead"));
  assert.deepEqual(await names("d"), ["ddata", "ddlink", "dDocs", "fdump it's.sql"]);
  assert.deepEqual(await names("a*"), ["fa*b"]);
  assert.deepEqual(await names("back\\"), ["fback\\slash"]);
  assert.deepEqual(await names("[x"), ["f[x]"]);
  assert.deepEqual(await names("new"), ["fnew\nline"]);
  assert.deepEqual(await names("."), ["d.git", "f.env"]);
  assert.equal((await names("")).length, 9);
  assert.deepEqual(await suggest(host, ON, join(d, "missing"), ""), []);
  for (const [n, what] of [["Docs", "folder"], ["dlink", "folder"], ["axb", "file"], ["axb/", "none"], ["dead", "none"]]) assert.equal(await whatIs(host, ON, `${d}/${n}`), what, n);
  assert.equal(await whatIs(host, ON, "/dev/null"), "other");
  assert.equal(await whatIs(host, ON, ""), "folder");
});

test("a preview opens a read-only copy and says when it can't", { skip: process.platform !== "linux" }, async () => {
  const bin = folder("open-bin"), tmp = folder("open tmp"), opened = join(root, "opened");
  const opener = (body) => fs.writeFileSync(join(bin, "xdg-open"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const h = { ...host, exec: (cmd, args, o) => run("/usr/bin/env", [`PATH=${bin}:${process.env.PATH}`, `TMPDIR=${tmp}`, cmd, ...args], o) };
  const all = join(tmp, `herdr-files-previews-${os.userInfo().uid}`), name = "it's -ż.pdf";
  fs.symlinkSync(root, all);
  await assert.rejects(previewFolder(h), /not a folder of yours/);
  fs.rmSync(all);
  for (const n of ["preview.old", "preview.new", "mine"]) fs.mkdirSync(join(all, n), { recursive: true });
  for (const n of ["preview.old", "mine"]) fs.utimesSync(join(all, n), 1e9, 1e9);
  const place = await previewFolder(h);
  assert.equal(join(place.folder, ".."), all);
  assert.deepEqual(fs.readdirSync(all).sort(), ["mine", "preview.new", place.folder.split("/").pop()].sort());
  assert.equal(fs.statSync(all).mode & 0o777, 0o700);
  fs.writeFileSync(join(place.folder, name), "x");
  // An app that stays open must not hold the window up.
  opener(`printf %s "$1" > ${opened}; exec sleep 6`);
  const start = Date.now();
  await openPreview(h, place, name);
  assert.ok(Date.now() - start < 5000);
  assert.equal(fs.readFileSync(opened, "utf8"), join(place.folder, name));
  assert.equal(fs.statSync(join(place.folder, name)).mode & 0o777, 0o400);
  opener("exit 3");
  await assert.rejects(openPreview(h, place, name), /No app/);
  await assert.rejects(openPreview(h, place, "x.exe"), /not opened/);
  await assert.rejects(openPreviews(h), /No file manager/);
  opener(`printf %s "$1" > ${opened}`);
  assert.equal(await openPreviews(h), all);
  assert.equal(fs.readFileSync(opened, "utf8"), all);
  await dropPreview(h, place);
  assert.ok(!fs.existsSync(place.folder));
});

test("from WSL, a preview goes to a Windows disk and Windows opens it", async () => {
  const ran = [], ok = (stdout = "") => ({ code: 0, stdout, stderr: "" }), id = "0".repeat(32);
  const h = { windows: false, exec: async (cmd, args) => {
    if (cmd === "wslpath") return ok(args[0] === "-w" ? "\\\\wsl.localhost\\U\\\n" : "/mnt/c/T/preview-x\n");
    if (cmd === "powershell.exe") throw new Error("not in PATH");
    assert.match(cmd, /^\/mnt\/c\/.*powershell\.exe$/);
    ran.push(args.at(-1));
    return ok(ran.at(-1).includes("CreateDirectory") ? `C:\\T\\preview-${id}\r\n` : "");
  } };
  const place = await previewFolder(h);
  assert.equal(place.folder, "/mnt/c/T/preview-x");
  await openPreview(h, place, "it's.pdf");
  assert.ok(ran.at(-1).includes(`'C:\\T\\preview-${id}\\it''s.pdf'`) && ran.at(-1).includes("Invoke-Item"));
  await assert.rejects(openPreview(h, place, "run.bat"), /not opened/);
});

test("shows progress; stopping leaves nothing behind", async () => {
  const a = folder("big-a"), b = folder("big-b");
  fs.writeFileSync(join(a, "big"), Buffer.alloc(20e6, 1));
  fs.writeFileSync(join(a, "next"), "x");
  slow = true;
  try {
    const job = {}, seen = [];
    let stopped;
    const r = await transfer(host, machine, "send", ["big", "next"].map((n) => ({ from: join(a, n), to: join(b, n), replace: false })), job, (i, u) => {
      if (u.percent !== undefined) seen.push(u.percent);
      if (u.percent !== undefined && !job.cancelled) {
        assert.equal(fs.readdirSync(b).length, 1, "copies into a temporary file first");
        stopped = Date.now();
        cancel(host, job);
      }
    });
    assert.ok(seen.length, "no progress seen");
    assert.ok(Date.now() - stopped < 5000, "stopping took too long");
    assert.deepEqual(r.map((x) => x.ok), [false, false]);
    assert.deepEqual(fs.readdirSync(b), []);
  } finally { slow = false; }
});

test("a window that goes away stops an scp that was only just starting", async () => {
  const a = folder("gone-a"), b = folder("gone-b");
  fs.writeFileSync(join(a, "big"), Buffer.alloc(20e6, 1));
  slow = true;
  try {
    const job = {};
    const done = transfer(host, machine, "send", [{ from: join(a, "big"), to: join(b, "big"), replace: false }], job);
    while (!job.id) await host.sleep(1);
    assert.ok(!job.terminal, "still starting");
    await abandon(host, job);
    assert.deepEqual((await done).map((r) => r.ok), [false]);
    assert.deepEqual(fs.readdirSync(b), []);
  } finally { slow = false; }
});

// Every way there is: on this computer, on a machine, to one, from one, and from one to another.
const other = () => ({ ...machine, name: "box2" });
const WAYS = { "on this computer": () => [null, null], "on a machine": () => [machine, machine], "to a machine": () => [null, machine], "from a machine": () => [machine, null], "between machines": () => [machine, other()] };
const parts = (d) => fs.readdirSync(d, { recursive: true }).filter((n) => n.includes(".herdr-part"));
const waiting = () => fs.readdirSync("/var/tmp").filter((n) => n.startsWith("herdr-files."));

for (const [way, ends] of Object.entries(WAYS)) for (const move of [false, true]) test(`${move ? "moves" : "copies"} ${way}`, async () => {
  const a = folder(`carry it's ${way} ${move}`), b = folder(`carry to [1] ${way} ${move}`), before = waiting();
  const make = () => {
    fs.mkdirSync(join(a, "dir ż/deep/empty"), { recursive: true });
    fs.writeFileSync(join(a, "dir ż/deep/-x"), "x");
    fs.writeFileSync(join(a, "dir ż/same"), "new");
    if (!fs.existsSync(join(a, "dir ż/link"))) fs.symlinkSync("deep", join(a, "dir ż/link"));
    for (const n of ["one", "two", "three"]) fs.writeFileSync(join(a, n), "new");
  };
  const go = (list) => carry(host, ...ends(), list.map(([n, folder, replace]) => ({ from: join(a, n), to: join(b, n), folder, replace, size: 3 })), {}, () => {}, move);
  make();
  assert.deepEqual(await go([["dir ż", true, false], ["one", false, false]]), [{ ok: true }, { ok: true }]);
  assert.deepEqual(fs.readdirSync(b, { recursive: true }).sort(), ["dir ż", "dir ż/deep", "dir ż/deep/-x", "dir ż/deep/empty", "dir ż/link", "dir ż/link/-x", "dir ż/link/empty", "dir ż/same", "one"]);
  assert.equal(fs.readlinkSync(join(b, "dir ż/link")), "deep");
  assert.deepEqual(fs.readdirSync(a).sort(), move ? ["three", "two"] : ["dir ż", "one", "three", "two"]);
  // Taken: not without being asked, and then the original stays. Merged: what else is there stays.
  make();
  fs.writeFileSync(join(b, "two"), "old"); fs.writeFileSync(join(b, "three"), "old");
  fs.writeFileSync(join(b, "dir ż/mine"), "mine"); fs.writeFileSync(join(b, "dir ż/same"), "old");
  const r = await go([["two", false, false], ["three", false, true], ["dir ż", true, true], ["one", false, false]]);
  assert.deepEqual(r.map((x) => [x.ok, x.warning]), [[false, undefined], [true, undefined], [true, undefined], [false, undefined]], JSON.stringify(r));
  assert.deepEqual(["two", "three", "dir ż/mine", "dir ż/same"].map((n) => fs.readFileSync(join(b, n), "utf8")), ["old", "new", "mine", "new"]);
  assert.deepEqual(fs.readdirSync(a).sort(), move ? ["one", "two"] : ["dir ż", "one", "three", "two"]);
  assert.deepEqual([parts(a), parts(b), waiting()], [[], [], before]);
});

test("keeps the original when it was changed while it was moved, or not all could be copied", async () => {
  const a = folder("moving"), b = folder("moved");
  fs.mkdirSync(join(a, "dir"));
  fs.writeFileSync(join(a, "dir/x"), "x");
  let [r] = await carry(host, null, machine, [{ from: join(a, "dir"), to: join(b, "dir"), folder: true, replace: false }], {}, (_i, now) => {
    if (now.state === "unpacking") fs.writeFileSync(join(a, "dir/late"), "late");
  }, true);
  assert.deepEqual([r.ok, r.warning], [true, "it was changed while it was copied"]);
  assert.deepEqual(fs.readdirSync(join(a, "dir")).sort(), ["late", "x"]);
  assert.deepEqual(fs.readdirSync(join(b, "dir")), ["x"]);
  // The home folder is not even renamed.
  const home = { ...host, exec: (cmd, args, o) => run("env", [`HOME=${join(a, "dir")}`, cmd, ...args], o) };
  [r] = await carry(home, null, null, [{ from: join(a, "dir"), to: join(b, "home"), folder: true, replace: false }], {}, () => {}, true);
  assert.match(r.error, /not moved: this is your home folder/);
  assert.ok(fs.existsSync(join(a, "dir/late")));
  // Over the folder that holds it.
  fs.mkdirSync(join(a, "in/in/in"), { recursive: true });
  fs.writeFileSync(join(a, "in/in/in/y"), "y");
  for (const to of [null, machine]) {
    [r] = await carry(host, null, to, [{ from: join(a, "in/in"), to: join(a, "in"), folder: true, replace: true }], {}, () => {}, true);
    assert.match(r.error, /holds it/);
    assert.ok(fs.existsSync(join(a, "in/in/in/y")));
  }
  assert.deepEqual([parts(a), parts(b)], [[], []]);
});

test("knows a folder's own things, and a folder that would go into itself, by any path", async () => {
  const d = folder("lies"), deep = join(d, "dir/deep");
  fs.mkdirSync(deep, { recursive: true });
  fs.writeFileSync(join(d, "f"), "");
  fs.symlinkSync("dir", join(d, "alias"));
  const paths = [join(d, "f"), join(d, "dir"), join(d, "alias")];
  for (const to of [null, ON]) {
    assert.deepEqual(await lies(host, null, paths, to, d), ["here", "here", "here"]);
    assert.deepEqual(await lies(host, null, paths, to, deep), ["apart", "around", "around"]);
    assert.deepEqual(await lies(host, null, [join(d, "alias/deep"), join(d, "f")], to, join(d, "dir")), ["here", "apart"]);
    assert.deepEqual(await lies(host, null, paths, to, folder("lies apart")), ["apart", "apart", "apart"]);
  }
  assert.deepEqual(parts(d), []);
});

test("stops a copy on one machine and leaves nothing half done", async () => {
  const a = folder("stop-a"), b = folder("stop-b"), job = {};
  execFileSync("mkfifo", [join(a, "never ends")]);
  const done = carry(host, machine, machine, [{ from: join(a, "never ends"), to: join(b, "x"), replace: false }, { from: join(a, "never ends"), to: join(b, "y"), replace: false }], job, () => {}, false);
  while (!job.terminal) await host.sleep(20);
  await cancel(host, job);
  assert.deepEqual((await done).map((r) => r.error), ["Cancelled", "Cancelled"]);
  assert.deepEqual(fs.readdirSync(b), []);
});

test("lists the machines with their addresses", async () => {
  assert.deepEqual(await machines(host), [{ name: ON, address: `${os.userInfo().username}@127.0.0.1:${port}` }, { name: "tube", address: "own connection" }]);
});
