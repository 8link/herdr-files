// Transfer logic, free of UI. `host` supplies what the app gives a mod:
//   { exec, hc, sleep, windows, wsl }   (see `herdr.d.ts`)
// `windows`: programs run on Windows. `wsl`: the distribution they run in instead.
//
// scp treats remote paths differently between versions (remote shell, or SFTP
// with globbing), so a remote path is never handed to it. Each transfer gets a
// private folder on the remote machine with symlinks under plain names, made
// through `exec`, whose arguments need no quoting. scp sees only those names.
//
// Data lands in a private temporary folder beside its destination and is renamed
// once complete, so a failed or cancelled copy never leaves a half-written file
// under the real name, and nobody else can tamper with it on a shared machine.

export class Cancelled extends Error {
  constructor() { super("Cancelled"); }
}

const EXISTS = 3, IS_FOLDER = 4;

/** "user@host:2222" as `hc machine ls` gives it -> what scp needs. */
export function parseTarget(target) {
  const at = target.lastIndexOf("@");
  const user = at < 0 ? "" : target.slice(0, at + 1);
  let host = target.slice(at + 1), port = null;
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(host);
  if (bracketed) [, host, port = null] = bracketed;
  else if (host.split(":").length === 2) [host, port] = host.split(":");
  if (!host || (port !== null && !/^\d+$/.test(port))) throw new Error(`Cannot read the SSH address "${target}"`);
  return { host: user + (host.includes(":") ? `[${host}]` : host), port };
}

export function baseName(path, windows) {
  return path.split(windows ? /[\\/]/ : "/").filter(Boolean).pop() ?? "";
}

export function joinPath(folder, name, windows) {
  const sep = windows ? "\\" : "/";
  return /[\\/]$/.test(folder) && (windows || folder.endsWith("/")) ? folder + name : folder + sep + name;
}

/** Why this computer can't store a file under this name, or null. */
export function badLocalName(name, windows) {
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\0")) return "invalid file name";
  if (windows && (/[<>:"\\|?*\u0000-\u001f]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name)))
    return "Windows does not allow this file name";
  return null;
}

function check(r, what) {
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${what} (exit ${r.code})`);
  return r;
}

const sh = (host, on, script, args = [], timeout = 30000) =>
  host.exec("sh", ["-c", script, "herdr-files", ...args], { on, timeout });

const quote = (s) => "'" + s.replace(/['‘’‚‛]/g, "$&$&") + "'";
const powershell = (host, script, timeout = 30000) =>
  host.exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); " + script], { timeout });

/** Windows paths as the WSL distribution that `exec` runs in sees them. */
export async function guestPaths(host, paths) {
  const out = [];
  for (const path of paths) {
    if (/^\/(?!\/)/.test(path)) { out.push(path); continue; }
    const plain = path.replaceAll("/", "\\").replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "");
    // The distribution's own files, seen from Windows.
    const own = /^\\\\(?:wsl\.localhost|wsl\$)\\([^\\]+)(.*)$/is.exec(plain);
    if (own && own[1].toLowerCase() === host.wsl.toLowerCase()) { out.push(own[2].replaceAll("\\", "/") || "/"); continue; }
    const r = check(await host.exec("wslpath", ["-a", "-u", plain], { timeout: 30000 }), `Cannot open ${path} in WSL`);
    // Only the newline wslpath adds: a name may end in one of its own.
    const linux = r.stdout.replace(/\r?\n$/, "");
    if (!linux.startsWith("/")) throw new Error(`Cannot open ${path} in WSL`);
    out.push(linux);
  }
  return out;
}

/** Whether a folder of this computer, as Linux sees it, is on a Windows disk or share (in WSL). */
export async function onWindowsDisk(host, folder) {
  // Not in WSL: there is no wslpath. The mount point says nothing, it can be changed.
  const r = await host.exec("wslpath", ["-w", folder], { timeout: 30000 }).catch(() => null);
  if (!r || r.code !== 0) return false;
  return /^[a-z]:/i.test(r.stdout) || /^\\\\(?!wsl\.localhost\\|wsl\$\\)/i.test(r.stdout);
}

/** The SSH address of a machine from `hc machine ls`. */
export async function findMachine(host, name) {
  const r = check(await host.hc(["machine", "ls", "--json"]), "Cannot list machines");
  const machine = (JSON.parse(r.stdout).machines ?? []).find((m) => m.name === name);
  if (!machine) throw new Error(`Machine "${name}" is not in hc machine ls`);
  if (machine.via || !machine.target) throw new Error(`"${name}" is connected with a custom command (--via), not SSH, so scp cannot reach it`);
  return { name, ...parseTarget(machine.target) };
}

export const LIST_LIMIT = 1000;
// What the app puts in place of bytes that aren't UTF-8. Such a name no longer
// names the file, and might name another one, so it can't be used.
const LOST = "\ufffd";

/** A folder on a machine (`on` null: this computer, not Windows): its real path and
 *  entries { kind, name, size, modified }, folders first. No path: the home folder.
 *  `size` in bytes and `modified` in seconds since 1970 are null when unknown. */
export async function listFolder(host, on, path) {
  const script = `cd -- "\${1:-$HOME}" || exit 1
d=$(pwd -P && printf x) || exit 1
printf '%s\\0' "$d"
set --
n=0
for p in * .[!.]* ..?*; do
  [ -e "$p" ] || [ -L "$p" ] || continue
  if [ -d "$p" ]; then k=d; elif [ -f "$p" ]; then k=f; elif [ -e "$p" ]; then k=o; else k=x; fi
  [ $k = x ] || set -- "$@" "./$p"
  printf '%s\\0%s\\0' "$k" "$p"
  n=$((n+1)); [ "$n" -gt ${LIST_LIMIT} ] && break
done
# One stat for all, a line each: GNU and BusyBox, else BSD (macOS).
[ $# = 0 ] || printf 's\\0%s\\0' "$(stat -L -c '%s %Y' "$@" 2>/dev/null || stat -L -f '%z %m' "$@" 2>/dev/null)"
exit 0`;
  const r = check(await sh(host, on, script, [path ?? ""]), "Cannot open this folder");
  // The x keeps the shell from dropping newlines that belong to the name.
  const [marked, ...fields] = r.stdout.split("\0");
  if (!marked.startsWith("/") || !marked.endsWith("\nx")) throw new Error("Cannot open this folder");
  const real = marked.slice(0, -2);
  if (real.includes(LOST)) throw new Error("This folder's path is not valid UTF-8, so its files cannot be named safely");
  const entries = [];
  let stats = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const kind = fields[i], name = fields[i + 1];
    if (kind === "s") stats = name.split("\n").map((line) => /^(\d+) (-?\d+)$/.exec(line));
    else entries.push({ kind: kind === "x" || name.includes(LOST) ? "o" : kind, name, size: null, modified: null, dangling: kind === "x" });
  }
  // Lines have no names, so if a file went away meanwhile, none can be trusted.
  const known = entries.filter((e) => !e.dangling);
  if (stats.length === known.length && stats.every(Boolean))
    known.forEach((e, i) => { e.size = Number(stats[i][1]); e.modified = Number(stats[i][2]); });
  for (const e of entries) delete e.dangling;
  const limited = entries.length > LIST_LIMIT;
  if (limited) entries.length = LIST_LIMIT;
  return { path: real, entries: sortEntries(entries, "name", false), limited };
}

/** The entries by "name", "modified" or "size": folders always first, what is
 *  unknown last, and equal ones by name. */
export function sortEntries(entries, by, descending) {
  const names = (a, b) => a.name.localeCompare(b.name), way = descending ? -1 : 1;
  return [...entries].sort((a, b) => {
    const folders = (b.kind === "d") - (a.kind === "d");
    if (folders) return folders;
    if (by === "name") return way * names(a, b);
    // A folder's own size says nothing about what is in it.
    if (by === "size" && a.kind === "d") return names(a, b);
    if (a[by] === null || b[by] === null) return (a[by] === null) - (b[by] === null) || names(a, b);
    return way * (a[by] - b[by]) || names(a, b);
  });
}

/** 1536 -> "1.5 KB" */
export function sizeText(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let n = bytes, unit = 0;
  // Not 1024: 1023.9 would round to "1024 KB".
  while (n >= 999.5 && unit < units.length - 1) { n /= 1024; unit++; }
  return `${unit && n < 9.95 ? n.toFixed(1) : Math.round(n)} ${units[unit]}`;
}

/** Seconds since 1970 -> "2026-12-24 19:08", in this computer's time zone. */
export function dateText(seconds) {
  const d = new Date(seconds * 1000), two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** For each path: "none", "file" or "folder". `on` null: this computer. */
export async function whatExists(host, on, paths) {
  if (!paths.length) return [];
  const names = { n: "none", f: "file", d: "folder" };
  let r;
  if (!on && host.windows)
    r = await powershell(host, `@(${paths.map(quote).join(",")}) | ForEach-Object { if ([IO.Directory]::Exists($_)) { 'd' } elseif ([IO.File]::Exists($_)) { 'f' } else { 'n' } }`);
  else r = await sh(host, on, 'for p; do if [ -d "$p" ]; then echo d; elif [ -e "$p" ] || [ -L "$p" ]; then echo f; else echo n; fi; done', paths);
  check(r, "Cannot check the destination");
  const out = r.stdout.trim().split(/\s+/).map((k) => names[k]);
  if (out.length !== paths.length || out.includes(undefined)) throw new Error("Cannot check the destination");
  return out;
}

/**
 * Sets `replace` on each file: whether it may overwrite `to`. Two files can land
 * on one name ("Report" and "report" on macOS and Windows), so only the first
 * may; the other then reports a clash instead of overwriting it.
 */
export function allowReplacing(files, existing) {
  const seen = new Set();
  return files.map((f) => {
    // Both ways, so letters with several lower-case forms (σ, ς) match too.
    const key = f.to.normalize("NFC").toLowerCase().toUpperCase();
    const replace = existing.has(f.to) && !seen.has(key);
    seen.add(key);
    return { ...f, replace };
  });
}

// A new folder only this user can enter, inside `folder`.
// (Windows: a name nobody can guess, with the access rules of `folder`, which
// the finished file gets as well.)
async function privateFolder(host, on, folder) {
  if (!on && host.windows) {
    const r = check(await powershell(host, `$n = '.herdr-part-' + [guid]::NewGuid().ToString('N'); [void][IO.Directory]::CreateDirectory([IO.Path]::Combine(${quote(folder)}, $n)); $n`), "Cannot write to this folder");
    const name = r.stdout.trim();
    if (!/^\.herdr-part-[0-9a-f]{32}$/.test(name)) throw new Error("Cannot write to this folder");
    return joinPath(folder, name, true);
  }
  const r = check(await sh(host, on, 'd=$(mktemp -d "${1%/}/.herdr-part-XXXXXXXX") && printf "%s" "${d##*/}"', [folder]), "Cannot write to this folder");
  if (!/^\.herdr-part-[A-Za-z0-9]+$/.test(r.stdout)) throw new Error("Cannot write to this folder");
  return joinPath(folder, r.stdout, false);
}

// Gives a finished temporary file its real name. Never replaces unless asked.
// A plain `mv` onto a folder moves into it, which `[ -d ]` alone can't rule out
// if the folder appears a moment later. So the rename names its exact target:
// GNU `mv -T`, else perl's rename and link (macOS has perl). With neither (Alpine),
// a plain `mv` after the checks has to do.
async function finish(host, on, part, path, replace) {
  let r;
  if (!on && host.windows)
    r = await powershell(host, `$a = ${quote(part)}; $b = ${quote(path)}; if ([IO.Directory]::Exists($b)) { exit ${IS_FOLDER} }; ` +
      (replace
        ? "if ([IO.File]::Exists($b)) { [IO.File]::Replace($a, $b, [NullString]::Value) } else { [IO.File]::Move($a, $b) }"
        : `if ([IO.File]::Exists($b)) { exit ${EXISTS} }; [IO.File]::Move($a, $b)`));
  else r = await sh(host, on, `[ -d "$2" ] && exit ${IS_FOLDER}
gnu=; mv --version 2>/dev/null | grep -q GNU && gnu=1
if [ "$3" = 1 ]; then
  if [ -e "$2" ]; then
    # Keep the old file's permissions, but never setuid and the like.
    m=$(stat -L -c %a -- "$2" 2>/dev/null || stat -L -f %Lp -- "$2") || exit 1
    # Windows drives in WSL may refuse chmod, so only when they differ.
    n=$(stat -L -c %a -- "$1" 2>/dev/null || stat -L -f %Lp -- "$1") || exit 1
    m=000$m; m=\${m#"\${m%???}"}; n=000$n; n=\${n#"\${n%???}"}
    [ "$m" = "$n" ] || chmod "$m" "$1" || exit 1
  fi
  if [ "$gnu" ]; then exec mv -fT -- "$1" "$2"; fi
  command -v perl >/dev/null || exec mv -f -- "$1" "$2"
  exec perl -e 'rename($ARGV[0], $ARGV[1]) or die "$!\n"' -- "$1" "$2"
fi
if [ -e "$2" ] || [ -L "$2" ]; then exit ${EXISTS}; fi
if [ "$gnu" ]; then
  mv -nT -- "$1" "$2"; c=$?
  # Still here: not replaced. Some versions of mv call that a success.
  if [ -e "$1" ] && { [ $c = 0 ] || [ -e "$2" ] || [ -L "$2" ]; }; then exit ${EXISTS}; fi
  exit $c
fi
command -v perl >/dev/null || exec mv -- "$1" "$2"
# link never replaces. Disks without hard links (exFAT) get a checked rename.
exec perl -e 'my ($a, $b) = @ARGV;
  if (link($a, $b)) { unlink($a); exit 0 }
  exit ${EXISTS} if -e $b || -l $b;
  rename($a, $b) or die "$!\n"' -- "$1" "$2"`, [part, path, replace ? "1" : "0"]);
  if (r.code === EXISTS) throw new Error("a file with this name already exists");
  if (r.code === IS_FOLDER) throw new Error("a folder with this name already exists");
  check(r, "Cannot name the finished file");
}

// Removes a private folder and the one file it may hold.
async function discard(host, on, folder, part) {
  try {
    if (!on && host.windows) await powershell(host, `[IO.File]::Delete(${quote(part)}); [IO.Directory]::Delete(${quote(folder)})`);
    else await sh(host, on, 'rm -f -- "$2"; rmdir -- "$1"', [folder, part]);
  } catch {}
}

/** The last thing a program printed, without scp's progress lines. */
export function lastWords(text) {
  const lines = text.split(/[\r\n]+/).map((l) => l.trim()).filter((l) => l && !/\d+%.*(\/s|ETA)/.test(l));
  return lines.slice(-3).join(" ");
}

const LABEL = "herdr-files.job";
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10).padEnd(8, "0");

async function labelled(host) {
  const list = JSON.parse(check(await host.hc(["ls", "--all", "--json"]), "hc ls failed").stdout);
  return (Array.isArray(list) ? list : list.terminals ?? []).filter((t) => t.argv?.[0] === "scp" && /^[a-z0-9]{12,}$/.test(t.labels?.[LABEL] ?? ""));
}

/** For a window going away: also finds an scp whose start was still under way. */
export async function abandon(host, job) {
  await cancel(host, job);
  for (let i = 0; job.id && i < 4; i++) {
    const mine = (await labelled(host)).filter((t) => t.labels[LABEL] === job.id && t.state === "live");
    if (mine.length) return void (await Promise.all(mine.map((t) => host.hc(["kill", t.address]))));
    await host.sleep(40);
  }
}

/** Removes ended copies that a closed window left in `hc ls --all`. */
export async function sweep(host) {
  for (const t of await labelled(host))
    if (t.state === "finished" && t.finished_ms < Date.now() - 60000) await host.hc(["rm", t.address]);
}

// scp runs in an hc terminal: `exec` ends programs after 10 minutes, and a
// terminal makes scp print its progress.
async function scp(host, machine, from, to, job, progress) {
  if (job.cancelled) throw new Cancelled();
  const run = check(await host.hc(["run", "--json", "--bg", "--no-notify", "--no-parent", "--label", `${LABEL}=${job.id ??= newId()}`, "--",
    "scp", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15",
    ...(machine.port ? ["-P", machine.port] : []), "--", from, to]), "Cannot start scp");
  const terminal = JSON.parse(run.stdout).address;
  job.terminal = terminal;
  try {
    for (let misses = 0, wait = 150; ; wait = Math.min(1000, wait * 2)) {
      await host.sleep(wait);
      if (job.cancelled) throw new Cancelled();
      let state;
      try {
        state = JSON.parse(check(await host.hc(["get", "--json", terminal]), "hc get failed").stdout);
        misses = 0;
      } catch (e) {
        if (++misses >= 5) throw new Error(`Lost track of the copy: ${e.message ?? e}`);
        continue;
      }
      const text = await host.hc(["read", "--lines", "20", terminal]).then((r) => (r.code === 0 ? r.stdout : ""), () => "");
      if (state.state === "finished") {
        if (state.exit_code === 0) return;
        throw new Error(lastWords(text) || `scp failed (exit ${state.exit_code ?? "unknown"})`);
      }
      const percent = [...text.matchAll(/(\d+)%/g)].pop();
      if (percent) progress(Number(percent[1]));
    }
  } finally {
    job.terminal = null;
    await host.hc(["kill", terminal]).catch(() => {});
    await host.hc(["rm", terminal]).catch(() => {});
  }
}

/** Stops the running copy; `transfer` then cleans up and returns. */
export async function cancel(host, job) {
  job.cancelled = true;
  if (job.terminal) await host.hc(["kill", job.terminal]).catch(() => {});
}

/**
 * Copies files one after another.
 *   direction  "send" (this computer -> machine) or "download"
 *   files      [{ from, to, replace }], full paths; replace: may overwrite `to`
 *   job        a plain object to hand to cancel()
 *   update     called with (index, { state, percent?, error? })
 * Resolves with [{ ok, error? }]; a failed file does not stop the others.
 */
export async function transfer(host, machine, direction, files, job, update = () => {}) {
  const on = machine.name, send = direction === "send";
  const results = files.map(() => ({ ok: false, error: "Cancelled" }));
  const stage = check(await sh(host, on, "umask 077; mktemp -d /tmp/herdr-files.XXXXXXXX"), "Cannot prepare the remote machine").stdout.trim();
  if (!/^\/tmp\/herdr-files\.[A-Za-z0-9]+$/.test(stage)) throw new Error("Cannot prepare the remote machine");
  const id = stage.split(".").pop();
  try {
    for (const [i, file] of files.entries()) {
      if (job.cancelled) break;
      update(i, { state: "copying" });
      // The temporary folder is inside the destination's own folder, so naming
      // the file is a rename, not another copy.
      const side = send ? on : null, windows = !send && host.windows;
      const cut = Math.max(file.to.lastIndexOf("/"), windows ? file.to.lastIndexOf("\\") : -1) + 1;
      const partName = `.herdr-part-${id}-${i}`, link = `${stage}/${i}`;
      let folder = null, part = null;
      try {
        folder = await privateFolder(host, side, file.to.slice(0, cut));
        part = joinPath(folder, partName, windows);
        check(await sh(host, on, 'ln -s -- "$1" "$2"', [send ? folder : file.from, link]), "Cannot prepare the remote machine");
        const remote = `${machine.host}:${link}${send ? `/${partName}` : ""}`;
        await scp(host, machine, send ? file.from : remote, send ? remote : part, job, (percent) => update(i, { state: "copying", percent }));
        if (job.cancelled) throw new Cancelled();
        await finish(host, side, part, file.to, file.replace);
        results[i] = { ok: true };
        update(i, { state: "done" });
      } catch (e) {
        const error = String(e?.message ?? e);
        results[i] = { ok: false, error };
        update(i, { state: "failed", error });
        if (e instanceof Cancelled || job.cancelled) break;
      } finally {
        if (folder) await discard(host, side, folder, part);
      }
    }
  } finally {
    // Only links live in there, so nothing they point at is touched.
    await sh(host, on, 'for l in "$1"/*; do [ -L "$l" ] && rm -f -- "$l"; done; rmdir -- "$1"', [stage]).catch(() => {});
  }
  return results;
}
