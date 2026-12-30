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

import { Buffer } from "buffer";

export class Cancelled extends Error {
  constructor() { super("Cancelled"); }
}

const EXISTS = 3, IS_FOLDER = 4;

/** "user@host", or with a port "ssh://user@host:2222", as `hc machine ls` gives it -> what scp needs. */
export function parseTarget(address) {
  const target = address.replace(/^ssh:\/\/([^/]+)\/?$/, "$1");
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

/** The folder a folder is in, or null at the top. */
export function parentOf(path, windows) {
  if (!windows) return path === "/" ? null : path.replace(/\/[^/]*$/, "") || "/";
  const plain = path.replace(/[\\/]+$/, "");
  // A drive, or a share of another computer.
  if (/^[a-z]:$/i.test(plain) || /^[\\/]{2}[^\\/]+[\\/][^\\/]+$/.test(plain)) return null;
  const parent = plain.replace(/[\\/][^\\/]*$/, "");
  return /^[a-z]:$/i.test(parent) ? `${parent}\\` : parent;
}

/** Why this computer can't store a file under this name, or null. */
export function badLocalName(name, windows) {
  if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\0")) return "invalid file name";
  if (windows && (/[<>:"\\|?*\u0000-\u001f]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(name)))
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
  host.exec(host.program ?? "powershell", ["-NoProfile", "-NonInteractive", "-Command",
    "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); " + script], { timeout });

// For this computer when it runs Windows, where there is no `sh`: a script whose failure is only its message.
const onWindows = (host, on) => !on && host.windows;
const tryPowershell = (host, script, timeout) =>
  powershell(host, `try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.GetBaseException().Message); exit 1 }`, timeout);
// $p: a path as typed, from the home folder if relative. "C:" alone would be the drive's current folder.
const windowsPath = (path) => `$p = ${quote(path ?? "")}; if ($p -match '^[A-Za-z]:$') { $p += '\\' }; ` +
  "$p = [IO.Path]::GetFullPath([IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'), $p)); ";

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

async function allMachines(host) {
  return JSON.parse(check(await host.hc(["machine", "ls", "--json"]), "Cannot list machines").stdout).machines ?? [];
}

/** The machines there are to choose from: [{ name, address }]. */
export const machines = async (host) => (await allMachines(host)).map((m) => ({ name: m.name, address: m.via || !m.target ? "own connection" : m.target.replace(/^ssh:\/\//, "") }));

/** The SSH address of a machine from `hc machine ls`. */
export async function findMachine(host, name) {
  const machine = (await allMachines(host)).find((m) => m.name === name);
  if (!machine) throw new Error(`Machine "${name}" is not in hc machine ls`);
  if (machine.via || !machine.target) throw new Error(`"${name}" is connected with a custom command (--via), not SSH, so scp cannot reach it`);
  return { name, ...parseTarget(machine.target) };
}

// A relative path is from the home folder.
const FROM_HOME = `p=\${1:-$HOME}
case $p in /*) ;; *) p=$HOME/$p ;; esac
`;

export const LIST_LIMIT = 1000;
// What the app puts in place of bytes that aren't UTF-8. Such a name no longer
// names the file, and might name another one, so it can't be used.
const LOST = "\ufffd";

/** A folder on a machine (`on` null: this computer, not Windows): its real path and
 *  entries { kind, name, size, modified }, folders first. No path: the home folder.
 *  `size` in bytes and `modified` in seconds since 1970 are null when unknown. */
export async function listFolder(host, on, path) {
  if (onWindows(host, on)) return listWindowsFolder(host, path);
  // CDPATH would send cd elsewhere, and make it print.
  const script = `${FROM_HOME}CDPATH= cd -- "$p" || exit 1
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

async function listWindowsFolder(host, path) {
  // Like Explorer, without what is both hidden and system: in a home folder, links nobody can open.
  const r = check(await tryPowershell(host, `${windowsPath(path)}if ($p.Length -gt [IO.Path]::GetPathRoot($p).Length) { $p = $p.TrimEnd('\\', '/') }
$o = New-Object Text.StringBuilder; [void]$o.Append($p).Append([char]0); $n = 0
foreach ($e in (New-Object IO.DirectoryInfo $p).EnumerateFileSystemInfos()) {
  if (($e.Attributes -band 6) -eq 6) { continue }
  if ($e -is [IO.DirectoryInfo]) { $k = 'd'; $s = 0 } else { $k = 'f'; $s = $e.Length }
  [void]$o.Append($k).Append([char]0).Append($e.Name).Append([char]0).Append($s).Append([char]0).Append([Math]::Floor(($e.LastWriteTimeUtc - [DateTime]'1970-01-01').TotalSeconds)).Append([char]0)
  if (++$n -gt ${LIST_LIMIT}) { break }
}
[Console]::Out.Write($o.ToString())`), "Cannot open this folder");
  const [real, ...fields] = r.stdout.split("\0"), entries = [];
  for (let i = 0; i + 3 < fields.length; i += 4)
    entries.push({ kind: fields[i + 1].includes(LOST) ? "o" : fields[i], name: fields[i + 1], size: Number(fields[i + 2]), modified: Number(fields[i + 3]) });
  const limited = entries.length > LIST_LIMIT;
  if (limited) entries.length = LIST_LIMIT;
  return { path: real, entries: sortEntries(entries, "name", false), limited };
}

/** The top folder of the git checkout a folder is in, else the folder itself. */
export async function projectFolder(host, on, folder) {
  const r = await host.exec("git", ["-C", folder, "rev-parse", "--show-toplevel"], { on, timeout: 30000 }).catch(() => null);
  return (r?.code === 0 && r.stdout.replace(/\r?\n$/, "")) || folder;
}

/** What was typed or pasted as an address -> a path for `listFolder`: from `folder`,
 *  unless it starts with ~ or at the top. "" is the home folder. */
export function addressPath(typed, folder, windows) {
  const path = unquoted(typed);
  if ((windows ? /^~([\\/]|$)/ : /^~(\/|$)/).test(path)) return path.replace(windows ? /^~[\\/]*/ : /^~\/*/, "");
  return (windows ? /^([a-z]:|[\\/])/i : /^\//).test(path) ? path : joinPath(folder, path, windows);
}

/** Where the last name in a path starts. */
export function nameStart(path, windows) {
  return Math.max(path.lastIndexOf("/"), windows ? path.lastIndexOf("\\") : -1) + 1;
}

/** Pasted paths often have quotes around them. */
export function unquoted(typed) {
  const path = typed.trim();
  return /^(['"]).+\1$/s.test(path) ? path.slice(1, -1) : path;
}

/** What a path names on a machine: "folder", "file", "other" (a device, say) or "none". */
export async function whatIs(host, on, path) {
  if (onWindows(host, on))
    return check(await tryPowershell(host, `${windowsPath(path)}if ([IO.Directory]::Exists($p)) { 'folder' } elseif ([IO.File]::Exists($p)) { 'file' } else { 'none' }`), "Cannot open this path").stdout.trim();
  const r = check(await sh(host, on, `${FROM_HOME}if [ -d "$p" ]; then echo folder; elif [ -f "$p" ]; then echo file; elif [ -e "$p" ]; then echo other; else echo none; fi`, [path]), "Cannot open this path");
  return r.stdout.trim();
}

/** The paths that text selected in a terminal may mean, likeliest first. Programs print them in quotes
 *  or brackets, with a line number after them, or broken over several rows. */
export function pathsIn(text, windows) {
  const lines = text.split("\n").map((l) => l.replace(/^[\s│┃▌▎⎿●•]+|[\s│┃]+$/g, "")).filter(Boolean);
  const found = [];
  const add = (path) => {
    // C0 and C1 controls: in no path anybody means.
    if (path && path.length <= 4096 && !/[\u0000-\u001f\u007f-\u009f\ufffd]/.test(path) && !found.includes(path)) found.push(path);
  };
  for (const whole of [lines.join(""), lines.join(" ")]) {
    add(whole);
    // [text](path) of Markdown, and Read(path) as agents show what they do.
    let path = /^(?:\[[^\]]*\]|[A-Za-z]+)\((.+)\)[.,;:]*$/.exec(whole)?.[1] ?? whole;
    for (let last; last !== path;) {
      last = path;
      path = path.replace(/^["'`“”‘’<([{]+|["'`“”‘’>,;:!?]+$/g, "").replace(/[)\]}]+$/, (end) => (/[([{]/.test(path) ? end : "")).trim();
    }
    if (/^file:\/\//i.test(path)) {
      path = path.replace(/^file:\/\/[^/]*/i, "");
      try { path = decodeURIComponent(path); } catch {}
      if (windows) path = path.replace(/^\/(?=[a-z]:)/i, "");
    }
    add(path);
    const dotless = path.replace(/\.+$/, "");
    // :12, :12:5, :12-20, (12,5), #L12, #L12-L20
    const plain = dotless.replace(/(?::\d+(?:[:-]\d+)*|\(\d+(?:[,:]\s*\d+)*\)|#L\d+(?:-L?\d+)?):?$/, "");
    for (const p of [dotless, plain]) {
      add(p);
      // @path as agents take it, a/path and b/path of git diff.
      add(p.replace(/^@/, ""));
      add(p.replace(/^[ab]\//, ""));
      // Git Bash.
      if (windows) add(p.replace(/^\/([a-z])\//i, "$1:/"));
    }
  }
  return found;
}

/** The first of the paths that is there: { path, kind }, `path` from the top and `kind` "file", "folder"
 *  or "other"; else null. Relative ones are from the home folder. */
export async function firstPath(host, on, paths) {
  if (!paths.length) return null;
  const names = { f: "file", d: "folder", o: "other" };
  const r = check(onWindows(host, on)
    ? await tryPowershell(host, `$found = ''; foreach ($q in @(${paths.map(quote).join(",")})) { try { $p = [IO.Path]::GetFullPath([IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'), $q)) } catch { continue }; if ([IO.File]::Exists($p)) { $found = "f$p"; break }; if ([IO.Directory]::Exists($p)) { $found = "d$p"; break } }; [Console]::Out.Write($found)`)
    : await sh(host, on, `for p; do
  case $p in /*) ;; *) p=$HOME/$p ;; esac
  if [ -f "$p" ]; then k=f; elif [ -d "$p" ]; then k=d; elif [ -e "$p" ]; then k=o; else continue; fi
  printf '%s' "$k$p"
  exit 0
done`, paths), "Cannot look for this file");
  return r.stdout ? { kind: names[r.stdout[0]], path: r.stdout.slice(1) } : null;
}

/** Folders and files in a folder whose names start with `start`, in any case:
 *  [{ kind, name }]. Hidden ones only when it starts with a dot. */
export async function suggest(host, on, folder, start) {
  if (onWindows(host, on)) {
    const found = check(await tryPowershell(host, `${windowsPath(folder)}$s = ${quote(start)}; $o = New-Object Text.StringBuilder; $n = 0
foreach ($e in (New-Object IO.DirectoryInfo $p).EnumerateFileSystemInfos()) {
  if (($e.Attributes -band 6) -eq 6 -or -not $e.Name.StartsWith($s, [StringComparison]::OrdinalIgnoreCase) -or ($s -eq '' -and $e.Name[0] -eq '.')) { continue }
  if ($e -is [IO.DirectoryInfo]) { $k = 'd' } else { $k = 'f' }
  [void]$o.Append($k).Append([char]0).Append($e.Name).Append([char]0)
  if (++$n -ge ${LIST_LIMIT}) { break }
}
[Console]::Out.Write($o.ToString())`), "Cannot open this folder");
    return named(found.stdout);
  }
  const pattern = start ? `${start.replace(/[\\*?[\]]/g, "\\$&")}*` : "[!.]*";
  // With -L, links count as what they point at.
  const r = check(await sh(host, on, `${FROM_HOME}find -L "\${p%/}/" -mindepth 1 -maxdepth 1 -iname "$2" \\( -type d -o -type f \\) -exec sh -c 'for p; do
  if [ -d "$p" ]; then k=d; else k=f; fi
  printf "%s\\0%s\\0" "$k" "\${p##*/}"
done' sh {} + 2>/dev/null | head -c 200000
exit 0`, [folder, pattern]), "Cannot open this folder");
  return named(r.stdout);
}

function named(output) {
  const fields = output.split("\0"), entries = [];
  // The last field is empty, or cut short.
  for (let i = 0; i + 2 < fields.length; i += 2)
    if (!fields[i + 1].includes(LOST)) entries.push({ kind: fields[i], name: fields[i + 1] });
  return sortEntries(entries, "name", false);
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

/** A path beside each taken one that is free: "a (2).txt", "src (2)". `files`: [{ to, folder }]. */
export async function freePaths(host, on, files) {
  const windows = onWindows(host, on), used = new Set(), out = [];
  for (const { to, folder } of files) {
    const cut = nameStart(to, windows), name = to.slice(cut), dot = folder ? -1 : name.lastIndexOf(".");
    // ".tar.gz" stays together.
    const end = dot > 0 ? (/\.tar\.[^.]+$/.exec(name)?.index || dot) : name.length;
    const tries = Array.from({ length: 98 }, (_x, i) => `${to.slice(0, cut)}${name.slice(0, end)} (${i + 2})${name.slice(end)}`);
    const kinds = await whatExists(host, on, tries);
    const free = tries.find((path, i) => kinds[i] === "none" && !used.has(path.toLowerCase()));
    if (!free) throw new Error(`${name}: there are too many copies already`);
    used.add(free.toLowerCase());
    out.push(free);
  }
  return out;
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
async function finish(host, on, part, path, replace, what = "Cannot name the finished file", type = "File") {
  let r;
  if (!on && host.windows)
    r = await powershell(host, `$a = ${quote(part)}; $b = ${quote(path)}; if ([IO.Directory]::Exists($b)) { exit ${IS_FOLDER} }; ` +
      (replace
        ? "if ([IO.File]::Exists($b)) { $old = $a + '.old'; " +
          // Windows can fail halfway, with the old file only under its backup name. If it can't be
          // put back either, it stays there: a folder that isn't empty is not removed.
          "try { [IO.File]::Replace($a, $b, $old) } catch { if (-not [IO.File]::Exists($b) -and [IO.File]::Exists($old)) { [IO.File]::Move($old, $b) }; throw }; " +
          "try { [IO.File]::SetAttributes($old, [IO.FileAttributes]::Normal); [IO.File]::Delete($old) } catch {} } else { [IO.File]::Move($a, $b) }"
        : `if ([IO.File]::Exists($b)) { exit ${EXISTS} }; [IO.${type}]::Move($a, $b)`));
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
# link never replaces. Folders, links (macOS would link what they point at) and
# disks without hard links (exFAT) get a checked rename.
exec perl -e 'my ($a, $b) = @ARGV;
  if (!-l $a && !-d $a && link($a, $b)) { unlink($a); exit 0 }
  exit ${EXISTS} if -e $b || -l $b;
  rename($a, $b) or die "$!\n"' -- "$1" "$2"`, [part, path, replace ? "1" : "0"]);
  if (r.code === EXISTS) throw new Error("a file with this name already exists");
  if (r.code === IS_FOLDER) throw new Error("a folder with this name already exists");
  check(r, what);
}

/** Gives a file or folder on a machine another name in its folder. Never replaces. */
export async function rename(host, on, folder, from, to) {
  const windows = onWindows(host, on), bad = badLocalName(to, windows);
  if (bad) throw new Error(`${to || "No name"}: ${bad}`);
  if (windows) {
    // The same name in other letters is no clash.
    const r = await tryPowershell(host, `$a = ${quote(joinPath(folder, from, true))}; $b = ${quote(joinPath(folder, to, true))}
if (-not $a.Equals($b, [StringComparison]::OrdinalIgnoreCase)) { if ([IO.Directory]::Exists($b)) { exit ${IS_FOLDER} }; if ([IO.File]::Exists($b)) { exit ${EXISTS} } }
if ([IO.Directory]::Exists($a)) { Rename-Item -LiteralPath $a -NewName ${quote(to)} } else { [IO.File]::Move($a, $b) }`);
    if (r.code === EXISTS) throw new Error("a file with this name already exists");
    if (r.code === IS_FOLDER) throw new Error("a folder with this name already exists");
    return void check(r, "Cannot rename");
  }
  await finish(host, on, joinPath(folder, from, false), joinPath(folder, to, false), false, "Cannot rename");
}

/** Makes a folder in a folder on a machine. */
export async function makeFolder(host, on, folder, name) {
  const windows = onWindows(host, on), bad = badLocalName(name, windows);
  if (bad) throw new Error(`${name || "No name"}: ${bad}`);
  const path = joinPath(folder, name, windows);
  const r = windows
    ? await tryPowershell(host, `$p = ${quote(path)}; if ([IO.Directory]::Exists($p) -or [IO.File]::Exists($p)) { exit ${EXISTS} }; [void][IO.Directory]::CreateDirectory($p)`)
    : await sh(host, on, `if [ -e "$1" ] || [ -L "$1" ]; then exit ${EXISTS}; fi; mkdir -- "$1"`, [path]);
  if (r.code === EXISTS) throw new Error(`${name}: this name is already taken`);
  check(r, "Cannot make this folder");
}

// What is never deleted, nor a folder that holds it: the home folder and the system. Checked for all before the first one goes.
const KEPT = 5;
const KEEP_WINDOWS = `$kept = @('UserProfile', 'Windows', 'ProgramFiles', 'ProgramFilesX86', 'CommonApplicationData') | ForEach-Object { [Environment]::GetFolderPath($_) } | Where-Object { $_ }
foreach ($p in $all) { $f = [IO.Path]::GetFullPath($p).TrimEnd('\\', '/')
  if ($f -match '^([A-Za-z]:)?$') { exit ${KEPT} }
  foreach ($k in $kept) { if (($k.TrimEnd('\\', '/') + '\\').StartsWith($f + '\\', [StringComparison]::OrdinalIgnoreCase)) { exit ${KEPT} } } }
`;
const KEEP = `h=$(CDPATH= cd -- "$HOME" 2>/dev/null && pwd -P)
for p; do
  case $p in /*[!/]*) ;; *) exit ${KEPT} ;; esac
  # By name too: some are links, as /bin on Linux and /etc on macOS.
  case $p in /|/bin|/boot|/dev|/etc|/home|/lib|/lib64|/mnt|/opt|/private|/proc|/root|/run|/sbin|/srv|/sys|/usr|/var|/Applications|/Library|/System|/Users|/Volumes|/lib32|/tmp) exit ${KEPT} ;; esac
  # Of a link only the link goes.
  if [ -L "$p" ] || [ ! -d "$p" ]; then continue; fi
  r=$(CDPATH= cd -- "$p" 2>/dev/null && pwd -P) || r=$p
  case $r in /|/bin|/boot|/dev|/etc|/home|/lib|/lib64|/mnt|/opt|/private|/proc|/root|/run|/sbin|/srv|/sys|/usr|/var|/Applications|/Library|/System|/Users|/Volumes|/private/etc|/private/tmp|/private/var|/tmp) exit ${KEPT} ;; esac
  # Windows' own, seen from WSL.
  case $r in /mnt/[a-z]|/mnt/[a-z]/Windows|/mnt/[a-z]/Program\\ Files|/mnt/[a-z]/Program\\ Files\\ \\(x86\\)|/mnt/[a-z]/ProgramData|/mnt/[a-z]/Users) exit ${KEPT} ;;
    /mnt/[a-z]/Users/*/*) ;; /mnt/[a-z]/Users/*) exit ${KEPT} ;; esac
  case $h/ in "$r"/*) exit ${KEPT} ;; esac
  case $HOME/ in "$p"/*) exit ${KEPT} ;; esac
done
`;

const IS_KEPT = "this is your home folder or part of the system, or a folder that holds them";
/** Throws if one of these is never deleted, and so not moved either. */
async function mayGo(host, on, paths) {
  const r = onWindows(host, on) ? await tryPowershell(host, `$all = @(${paths.map(quote).join(",")})\n${KEEP_WINDOWS}`) : await sh(host, on, `${KEEP}exit 0`, paths);
  if (r.code === KEPT) throw new Error(`not moved: ${IS_KEPT}`);
  check(r, "Cannot move this");
}

/** Deletes files, or folders with all that is in them, on a machine. Of a link, only the link. */
export async function remove(host, on, paths, isFolder) {
  if (!paths.length) return;
  let r;
  if (onWindows(host, on)) {
    // Windows deletes nothing read-only, and git's own files are. Links (1024) are not entered.
    const script = isFolder
      ? `function Free($d) { foreach ($e in $d.GetFileSystemInfos()) { if ($e.Attributes -band 1024) { continue }; if ($e.Attributes -band 1) { $e.Attributes = $e.Attributes -bxor 1 }; if ($e -is [IO.DirectoryInfo]) { Free $e } } }
foreach ($p in $all) { $d = New-Object IO.DirectoryInfo $p; if (-not ($d.Attributes -band 1024)) { Free $d }; [IO.Directory]::Delete($p, -not ($d.Attributes -band 1024)) }`
      : "foreach ($p in $all) { $f = New-Object IO.FileInfo $p; if ($f.Exists) { if ($f.Attributes -band 1) { $f.Attributes = $f.Attributes -bxor 1 }; $f.Delete() } }";
    r = await tryPowershell(host, `$all = @(${paths.map(quote).join(",")})\n${KEEP_WINDOWS}${script}`, 600000);
  // Without -r, a file that has become a folder meanwhile stays. Another disk or server mounted there is not emptied.
  } else r = await sh(host, on, `${KEEP}${isFolder ? "o=; case $(rm --help 2>&1) in *preserve-root*=all*) o='--one-file-system --preserve-root=all' ;; *one-file-system*) o=--one-file-system ;; esac\nrm -rf $o" : "rm -f"} -- "$@"`, paths, 600000);
  if (r.code === KEPT) throw new Error(`Nothing was deleted: ${IS_KEPT}`);
  check(r, "Cannot delete");
}

/** How many files and folders are in these folders, all the way down, or null if that takes too long to find out. Links are not entered. */
export async function countIn(host, on, folders) {
  const most = 100000;
  const r = await (onWindows(host, on)
    ? tryPowershell(host, `$n = 0; $left = New-Object Collections.Generic.Stack[string]; foreach ($p in @(${folders.map(quote).join(",")})) { if (-not ([IO.File]::GetAttributes($p) -band 1024)) { $left.Push($p) } }
while ($left.Count) { foreach ($e in (New-Object IO.DirectoryInfo $left.Pop()).GetFileSystemInfos()) { if (++$n -gt ${most}) { exit 1 }; if ($e -is [IO.DirectoryInfo] -and -not ($e.Attributes -band 1024)) { $left.Push($e.FullName) } } }
$n`, 15000)
    // A name may have newlines in it, so a dot for each. The folders themselves don't count.
    : sh(host, on, `n=$(for p; do find "$p" -exec sh -c 'for x; do printf .; done' x {} + || printf '!'; done 2>/dev/null | head -c ${most + 1}) || exit 1
case $n in *!*) exit 1 ;; esac
[ \${#n} -le ${most} ] && echo $((\${#n} - $#))`, folders, 15000)).catch(() => null);
  return r?.code === 0 && /^\d+\s*$/.test(r.stdout) ? Number(r.stdout) : null;
}

// What a double-click only shows, whatever is in the file. A list of the dangerous types
// instead would always miss some. HTML and SVG can hold scripts, so they are shown as text.
const VIEWED = new Set(("pdf txt md markdown log json csv rtf epub doc docx xls xlsx ppt pptx odt ods odp " +
  "png jpg jpeg jfif gif webp bmp tif tiff heic heif avif ico " +
  "mp3 wav ogg oga opus flac m4a aac mp4 m4v mov mkv webm avi mpg mpeg").split(" "));

/** Whether a file may be opened by its own type. Others may only be shown as text. */
export function opensAsIs(name) {
  return VIEWED.has(/[^/]\.([^.]+)$/.exec(name)?.[1].toLowerCase());
}

/** The name for a temporary copy: one this computer allows, and that opens as text if need be. */
export function previewName(name, windows) {
  let plain = name;
  if (windows) {
    plain = name.replace(/[<>:"\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "_");
    if (badLocalName(plain, true)) plain = `_${plain}`;
  }
  return opensAsIs(name) && opensAsIs(plain) ? plain : `${plain}.txt`;
}

/** Whether a file on a machine looks like text: no zero bytes at its start. */
export async function looksLikeText(host, on, path) {
  if (onWindows(host, on))
    return check(await tryPowershell(host, `$f = [IO.File]::Open(${quote(path)}, 'Open', 'Read', 'ReadWrite'); try { $b = New-Object byte[] 8192; $n = $f.Read($b, 0, 8192) } finally { $f.Close() }
if ($n -and [Array]::IndexOf($b, [byte]0, 0, $n) -ge 0) { 'binary' } else { 'text' }`), "Cannot read this file").stdout.trim() === "text";
  const r = check(await sh(host, on, `: < "$1" || exit 1
a=$(head -c 8192 < "$1" | wc -c) && b=$(head -c 8192 < "$1" | LC_ALL=C tr -d '\\000' | wc -c) || exit 1
[ "$a" -eq "$b" ] && echo text || echo binary`, [path]), "Cannot read this file");
  return r.stdout.trim() === "text";
}

/** The first `limit` bytes of a file on a machine, 4 MB at most: { size, bytes }, with the size of the whole file. */
export async function readStart(host, on, path, limit) {
  const r = check(onWindows(host, on)
    ? await tryPowershell(host, `$f = [IO.File]::Open(${quote(path)}, 'Open', 'Read', 'ReadWrite'); try { $b = New-Object byte[] ${limit}; $n = 0; while ($n -lt ${limit} -and ($r = $f.Read($b, $n, ${limit} - $n)) -gt 0) { $n += $r }; [string]$f.Length } finally { $f.Close() }
[Convert]::ToBase64String($b, 0, $n)`, 120000)
    : await sh(host, on, 's=$(wc -c < "$1") && echo $s && head -c "$2" < "$1" | base64', [path, String(limit)], 120000), "Cannot read this file");
  const end = r.stdout.indexOf("\n"), bytes = Buffer.from(r.stdout.slice(end + 1).replace(/\s+/g, ""), "base64");
  return { size: Math.max(Number(r.stdout.slice(0, end)) || 0, bytes.length), bytes };
}

/** The same as text in UTF-8, with \ufffd for what is not. Not from the bytes: in Herdr 0.1.21
 *  for Windows Buffer's toString gives nothing, and a mod's own loop over 1 MB takes too long. */
export async function readText(host, on, path, limit) {
  const r = check(onWindows(host, on)
    ? await tryPowershell(host, `$f = [IO.File]::Open(${quote(path)}, 'Open', 'Read', 'ReadWrite'); try { $b = New-Object byte[] ${limit}; $n = 0; while ($n -lt ${limit} -and ($r = $f.Read($b, $n, ${limit} - $n)) -gt 0) { $n += $r }; $s = $f.Length } finally { $f.Close() }
[Console]::Out.Write([string]$s + [char]10 + [Text.Encoding]::UTF8.GetString($b, 0, $n))`, 120000)
    : await sh(host, on, 's=$(wc -c < "$1") && echo $s && head -c "$2" < "$1"', [path, String(limit)], 120000), "Cannot read this file");
  const end = r.stdout.indexOf("\n"), text = r.stdout.slice(end + 1);
  return { size: Number(r.stdout.slice(0, end)) || text.length, text };
}

/** Copies a file of this computer into a folder of ours. */
export async function copyHere(host, from, to) {
  check(host.windows
    // Not read-only as the original may be, or it could not be deleted.
    ? await tryPowershell(host, `[IO.File]::Copy(${quote(from)}, ${quote(to)}); [IO.File]::SetAttributes(${quote(to)}, 'Normal')`, 600000)
    : await sh(host, null, 'cat < "$1" > "$2"', [from, to], 600000), "Cannot copy this file");
}

// Windows' PowerShell as programs in WSL can start it, or null outside WSL.
async function windowsFromWsl(host) {
  const r = await host.exec("wslpath", ["-w", "/"], { timeout: 30000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  // PATH may be set to leave Windows' folders out.
  for (const program of ["powershell.exe", "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"]) {
    const outside = { exec: host.exec, program };
    if ((await powershell(outside, "exit 0").catch(() => null))?.code === 0) return outside;
  }
  return null;
}

// All previews are in one folder in the temporary one, each in a folder of its own, as names may repeat.
const PREVIEWS = "herdr-files-previews";
const WINDOWS_PREVIEWS = `$t = [IO.Path]::Combine([IO.Path]::GetTempPath(), '${PREVIEWS}'); [void][IO.Directory]::CreateDirectory($t); `;
// Others can write to /tmp too, so a folder there may be somebody else's trap.
const UNIX_PREVIEWS = `t=\${TMPDIR:-/tmp}; t=\${t%/}/${PREVIEWS}-$(id -u)
mkdir -m 700 -- "$t" 2>/dev/null
{ [ -d "$t" ] && [ ! -L "$t" ] && [ -O "$t" ] && chmod 700 -- "$t"; } || { echo "$t is not a folder of yours" >&2; exit 1; }
`;

/**
 * A new private folder for one previewed file. The app that opens the file may need it
 * for long, so it is not deleted afterwards: this deletes those older than a day.
 * Resolves with { folder, windows, outside }: `windows` is the folder as Windows names it,
 * if Windows is to open the file, and `outside` the host to do that with. From WSL the
 * file goes to a Windows disk, as Windows' apps distrust files in the distribution.
 */
export async function previewFolder(host) {
  const outside = host.windows ? host : await windowsFromWsl(host);
  if (outside) {
    const r = check(await powershell(outside, WINDOWS_PREVIEWS +
      "Get-ChildItem -LiteralPath $t -Directory -Filter 'preview-*' -ErrorAction SilentlyContinue | Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-1) } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue; " +
      "$d = [IO.Path]::Combine($t, 'preview-' + [guid]::NewGuid().ToString('N')); [void][IO.Directory]::CreateDirectory($d); $d"), "Cannot make a temporary folder");
    const windows = r.stdout.trim();
    if (!/[\\/]preview-[0-9a-f]{32}$/.test(windows)) throw new Error("Cannot make a temporary folder");
    if (host.windows) return { folder: windows, windows, outside };
    const linux = check(await host.exec("wslpath", ["-a", "-u", windows], { timeout: 30000 }), "Cannot make a temporary folder").stdout.trim();
    if (!linux.startsWith("/")) throw new Error("Cannot make a temporary folder");
    return { folder: linux, windows, outside };
  }
  const r = check(await sh(host, null, `${UNIX_PREVIEWS}find "$t/" -maxdepth 1 -type d -name 'preview.*' -mmin +1440 -exec rm -rf -- {} + 2>/dev/null
d=$(mktemp -d "$t/preview.XXXXXXXX") && printf %s "$d"`), "Cannot make a temporary folder");
  const folder = r.stdout.trim();
  if (!/\/preview\.[A-Za-z0-9]+$/.test(folder)) throw new Error("Cannot make a temporary folder");
  return { folder, windows: null, outside: null };
}

/** Opens the folder all previews are in with this computer's file manager. Resolves with its path. */
export async function openPreviews(host) {
  const outside = host.windows ? host : await windowsFromWsl(host);
  if (outside) return check(await powershell(outside, `${WINDOWS_PREVIEWS}Invoke-Item -LiteralPath $t; $t`), "Cannot open the previews folder").stdout.trim();
  const folder = check(await sh(host, null, `${UNIX_PREVIEWS}printf %s "$t"`), "Cannot open the previews folder").stdout;
  await openHere(host, folder, `No file manager could open ${folder}`);
  return folder;
}

// Opens a path with the app Linux or macOS has for it.
async function openHere(host, path, failure) {
  // xdg-open may stay for as long as the app it started, so only an early end counts.
  const r = await sh(host, null, `[ "$(uname)" = Darwin ] && exec open "$1"
command -v xdg-open >/dev/null || exit 127
nohup xdg-open "$1" </dev/null >/dev/null 2>&1 &
i=0
while [ $i -lt 20 ]; do
  kill -0 $! 2>/dev/null || { wait $!; exit $?; }
  sleep 0.1
  i=$((i+1))
done
exit 0`, [path]);
  if (r.code === 127) throw new Error(`${failure}: xdg-open is missing, install xdg-utils`);
  check(r, failure);
}

/** Opens a file in a preview folder with this computer's own app for it. It is made
 *  read-only first, as changes to this copy would go nowhere. */
export async function openPreview(host, place, name) {
  if (!opensAsIs(name)) throw new Error(`${name}: this type is not opened`);
  if (place.windows) {
    // The mark browsers leave too: Office opens the file protected, and Windows warns of programs.
    // A type without an app gets Windows' own "Open with" dialog.
    check(await powershell(place.outside, `$p = ${quote(joinPath(place.windows, name, true))}; ` +
      "try { Set-Content -LiteralPath $p -Stream 'Zone.Identifier' -Value '[ZoneTransfer]', 'ZoneId=3' } catch {}; " +
      "[IO.File]::SetAttributes($p, [IO.FileAttributes]::ReadOnly); " +
      "try { Invoke-Item -LiteralPath $p } catch { Start-Process -FilePath 'rundll32.exe' -ArgumentList ('shell32.dll,OpenAs_RunDLL ' + $p) }"), `Cannot open ${name}`);
    return;
  }
  const path = joinPath(place.folder, name, false);
  await sh(host, null, 'chmod 400 -- "$1"', [path]);
  await openHere(host, path, `No app on this computer could open ${name}`);
}

/** Deletes a preview folder whose file was not opened after all. */
export async function dropPreview(host, place) {
  try {
    if (place.windows) await powershell(place.outside, `Remove-Item -LiteralPath ${quote(place.windows)} -Recurse -Force`);
    else await sh(host, null, 'rm -rf -- "$1"', [place.folder]);
  } catch {}
}

// Folders travel as one packed file: quick with thousands of small files, links stay links, and
// there is one progress to show. tar's messages are to be in English, and names read as UTF-8:
// macOS' tar refuses others than plain ones without.
const TAR = "LC_CTYPE=${LC_ALL:-${LC_CTYPE:-${LANG:-C}}}; LC_MESSAGES=C; unset LC_ALL LANGUAGE; case $LC_CTYPE in *[Uu][Tt][Ff]*) ;; *) LC_CTYPE=C.UTF-8; [ \"$(uname)\" != Darwin ] || LC_CTYPE=UTF-8 ;; esac; export LC_CTYPE LC_MESSAGES; COPYFILE_DISABLE=1; export COPYFILE_DISABLE\n";
// Windows' own: Git's takes C: for a server name.
const WINDOWS_TAR = "$tar = [IO.Path]::Combine([Environment]::SystemDirectory, 'tar.exe'); $utf8 = @('--options', 'hdrcharset=UTF-8'); if (-not [IO.File]::Exists($tar)) { $tar = 'tar'; $utf8 = @() }; ";
// The most `exec` allows.
const LONG = 600000;

// tar goes on after what it cannot read or store, and says so at the end. That is worth a
// warning, unless the rest may be missing too.
function tarResult(r, what) {
  const words = r.stderr.trim().split(/\r?\n/).filter(Boolean);
  if (r.code === 0) return null;
  if (r.code !== 9 || /no space|quota|truncated|unexpected|not recoverable|input\/output|damaged|corrupt/i.test(r.stderr)) throw new Error(words[0] || `${what} (exit ${r.code})`);
  return words[0] ?? "some of it could not be copied";
}

// A new private folder for what is on its way.
async function temporary(host, on) {
  const windows = onWindows(host, on);
  const made = check(windows
    ? await tryPowershell(host, "$d = [IO.Path]::Combine([IO.Path]::GetTempPath(), 'herdr-files-' + [guid]::NewGuid().ToString('N')); [void][IO.Directory]::CreateDirectory($d); $d")
    // Not /tmp, which is often in memory.
    : await sh(host, on, "umask 077; mktemp -d /var/tmp/herdr-files.XXXXXXXX"), "Cannot make a temporary folder").stdout.trim();
  if (!(windows ? /[\\/]herdr-files-[0-9a-f]{32}$/ : /^\/var\/tmp\/herdr-files\.[A-Za-z0-9]+$/).test(made)) throw new Error("Cannot make a temporary folder");
  return made;
}

/** Packs a folder into a file in a new private folder. Resolves with { folder, archive, warning }. */
async function pack(host, on, from) {
  const windows = onWindows(host, on), folder = await temporary(host, on);
  const packed = { folder, archive: joinPath(folder, "folder.tar.gz", windows), warning: null };
  try {
    packed.warning = tarResult(windows
      ? await powershell(host, `${WINDOWS_TAR}Set-Location -LiteralPath ${quote(from)}; & $tar -czf ${quote(packed.archive)} .; if ($LASTEXITCODE) { exit 9 }`, LONG)
      : await sh(host, on, `${TAR}cd -- "$1" || exit 1
tar -czf "$2" . || exit 9`, [from, packed.archive], LONG), "Cannot pack this folder");
  } catch (e) { await unpacked(host, on, folder); throw e; }
  return packed;
}

// Removes a private folder with all in it. Links in it are not followed.
async function unpacked(host, on, folder) {
  try {
    if (onWindows(host, on)) await powershell(host, `[IO.Directory]::Delete(${quote(folder)}, $true)`, LONG);
    else await sh(host, on, 'chmod -R u+rwX -- "$1" 2>/dev/null; rm -rf -- "$1"', [folder], LONG);
  } catch {}
}

/** Unpacks into `to`: a new folder, or with `merge` one that is there. Resolves with a warning or null. */
async function unpack(host, on, folder, archive, to, merge) {
  const inside = joinPath(folder, "unpacked", onWindows(host, on));
  let warning;
  if (onWindows(host, on)) {
    const target = merge ? to : inside;
    warning = tarResult(await powershell(host, `${WINDOWS_TAR}[void][IO.Directory]::CreateDirectory(${quote(target)}); Set-Location -LiteralPath ${quote(target)}; & $tar -xzf ${quote(archive)} @utf8; if ($LASTEXITCODE) { exit 9 }`, LONG), "Cannot unpack this folder");
  } else
    // As this user's own files, and never setuid and the like.
    warning = tarResult(await sh(host, on, `${TAR}mkdir -- "$2" && cd -- "$2" || exit 1
tar -xozf "$1"; c=$?
chmod u+rwx . || exit 1
find . ! -type l \\( -perm -4000 -o -perm -2000 \\) -exec chmod ug-s {} +
rm -f -- "$1"
if [ "$3" ]; then
  # Without ".": the folder that is there keeps its own permissions.
  set --  "$3"
  for p in * .[!.]* ..?*; do if [ -e "$p" ] || [ -L "$p" ]; then set -- "$@" "./$p"; fi; done
  to=$1; shift
  [ $# = 0 ] || tar -cf - "$@" | (cd -- "$to" && tar -xof -) || exit 1
fi
[ $c = 0 ] || exit 9`, [archive, inside, merge ? to : ""], LONG), "Cannot unpack this folder");
  if (!merge) await finish(host, on, inside, to, false, "Cannot name the finished folder", "Directory");
  return warning;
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
  return (Array.isArray(list) ? list : list.terminals ?? []).filter((t) => ["scp", "sh", "powershell"].includes(t.argv?.[0]) && /^[a-z0-9]{12,}$/.test(t.labels?.[LABEL] ?? ""));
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

// Copying runs in an hc terminal: `exec` ends programs after 10 minutes, and a terminal makes scp print its progress.
// `look` gets what is on that terminal, each time.
async function runLong(host, on, argv, job, what, look) {
  if (job.cancelled) throw new Cancelled();
  const run = check(await host.hc(["run", "--json", "--bg", "--no-notify", "--no-parent", ...(on ? ["--on", on] : []), "--label", `${LABEL}=${job.id ??= newId()}`, "--", ...argv]), `Cannot start ${what}`);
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
        throw new Error(lastWords(text) || `${what} failed (exit ${state.exit_code ?? "unknown"})`);
      }
      await look(text);
    }
  } finally {
    job.terminal = null;
    await host.hc(["kill", terminal]).catch(() => {});
    await host.hc(["rm", terminal]).catch(() => {});
  }
}

const scp = (host, machine, from, to, job, progress) => runLong(host, null,
  ["scp", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=15", ...(machine.port ? ["-P", machine.port] : []), "--", from, to], job, "scp", (text) => {
    // "photo.jpg   45%   12MB   3.4MB/s   00:13 ETA"
    const now = [...text.matchAll(/(\d+)%(?:\s+\S+\s+([\d.]+\s?[KMGT]?B\/s)(?:\s+([\d:]+)\s+ETA)?)?/g)].pop();
    if (now) progress({ percent: Number(now[1]), speed: now[2]?.replace(/\s?([KMGT]?B)/, " $1"), left: now[3] });
  });

/** Stops the running copy; `transfer` then cleans up and returns. */
export async function cancel(host, job) {
  job.cancelled = true;
  if (job.terminal) await host.hc(["kill", job.terminal]).catch(() => {});
}

/**
 * Copies files one after another.
 *   direction  "send" (this computer -> machine) or "download"
 *   files      [{ from, to, replace, folder }], full paths; replace: may overwrite `to`;
 *              folder: it is one, and with `replace` goes into the one that is there
 *   job        a plain object to hand to cancel()
 *   update     called with (index, { state, percent?, speed?, left?, error? });
 *              state: "packing", "copying", "unpacking", "done" or "failed"
 * Resolves with [{ ok, error?, warning? }]; a failed file does not stop the others.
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
      update(i, { state: file.folder ? "packing" : "copying" });
      // The temporary folder is inside the destination's own folder, so naming
      // the file is a rename, not another copy.
      const side = send ? on : null, windows = !send && host.windows;
      const cut = Math.max(file.to.lastIndexOf("/"), windows ? file.to.lastIndexOf("\\") : -1) + 1;
      const partName = `.herdr-part-${id}-${i}`, link = `${stage}/${i}`;
      let folder = null, part = null, packed = null;
      try {
        if (file.folder) {
          packed = await pack(host, send ? null : on, file.from);
          if (job.cancelled) throw new Cancelled();
          update(i, { state: "copying" });
        }
        const from = packed?.archive ?? file.from;
        folder = await privateFolder(host, side, file.to.slice(0, cut));
        part = joinPath(folder, partName, windows);
        check(await sh(host, on, 'ln -s -- "$1" "$2"', [send ? folder : from, link]), "Cannot prepare the remote machine");
        const remote = `${machine.host}:${link}${send ? `/${partName}` : ""}`;
        await scp(host, machine, send ? from : remote, send ? remote : part, job, (now) => update(i, { state: "copying", ...now }));
        if (job.cancelled) throw new Cancelled();
        let warning = null;
        if (packed) {
          update(i, { state: "unpacking" });
          warning = await unpack(host, side, folder, part, file.to, file.replace);
          warning = packed.warning ?? warning;
        } else await finish(host, side, part, file.to, file.replace);
        results[i] = warning ? { ok: true, warning } : { ok: true };
        update(i, { state: "done", warning });
      } catch (e) {
        const error = String(e?.message ?? e);
        results[i] = { ok: false, error };
        update(i, { state: "failed", error });
        if (e instanceof Cancelled || job.cancelled) break;
      } finally {
        if (packed) await unpacked(host, send ? null : on, packed.folder);
        if (folder) await (file.folder ? unpacked(host, side, folder) : discard(host, side, folder, part));
      }
    }
  } finally {
    // Only links live in there, so nothing they point at is touched.
    await sh(host, on, 'for l in "$1"/*; do [ -L "$l" ] && rm -f -- "$l"; done; rmdir -- "$1"', [stage]).catch(() => {});
  }
  return results;
}

const folderOf = (path, windows) => path.slice(0, nameStart(path, windows)) || path;

/**
 * How things on one machine lie to a folder they are to go into, on the same or another machine: for each path "apart",
 * "here" (it is in that folder already) or "around" (the folder is in it). Paths and machine names don't tell: links and
 * mounts, letters of either case, one computer under two names. So a new empty folder is made there, and looked for here.
 */
export async function lies(host, from, paths, to, folder) {
  const made = await privateFolder(host, to, folder), name = baseName(made, onWindows(host, to));
  try {
    const r = check(onWindows(host, from)
      ? await tryPowershell(host, `foreach ($p in @(${paths.map(quote).join(",")})) { $n = ${quote(name)}
  if ([IO.Directory]::Exists([IO.Path]::Combine([IO.Path]::GetDirectoryName($p), $n))) { 'here'; continue }
  $found = $false; $left = New-Object Collections.Generic.Stack[string]; if ([IO.Directory]::Exists($p)) { $left.Push($p) }
  while ($left.Count -and -not $found) { try { $all = (New-Object IO.DirectoryInfo $left.Pop()).GetDirectories() } catch { continue }; foreach ($d in $all) { if ($d.Name -eq $n) { $found = $true; break }; if (-not ($d.Attributes -band 1024)) { $left.Push($d.FullName) } } }
  if ($found) { 'around' } else { 'apart' } }`, 120000)
      // What can't be read is not copied either, so that is no error here.
      : await sh(host, from, `n=$1; shift
for p; do if [ -d "\${p%/*}/$n" ]; then echo here; elif [ -d "$p" ] && [ -n "$(find -H "$p" -type d -name "$n" -print 2>/dev/null | head -n 1)" ]; then echo around; else echo apart; fi; done`, [name, ...paths], 120000), "Cannot check the folders");
    const out = r.stdout.trim().split(/\s+/);
    if (out.length !== paths.length || out.some((k) => !["here", "around", "apart"].includes(k))) throw new Error("Cannot check the folders");
    return out;
  } finally {
    await (onWindows(host, to) ? powershell(host, `[IO.Directory]::Delete(${quote(made)})`) : sh(host, to, 'rmdir -- "$1"', [made])).catch(() => {});
  }
}

// Now, by the clock of a machine's own disk, to tell later whether something was changed since. A file, or on Windows a number.
async function now(host, on) {
  if (onWindows(host, on)) return check(await tryPowershell(host, "[string][DateTime]::UtcNow.Ticks"), "Cannot read the time").stdout.trim();
  return `${await temporary(host, on)}/now`;
}
const mark = (host, on, since) => onWindows(host, on) ? null : sh(host, on, ': > "$1"', [since]).then((r) => check(r, "Cannot make a temporary file"));

// Whether something in there was changed since. If that can't be told, it was.
async function changed(host, on, path, since) {
  const r = await (onWindows(host, on)
    ? tryPowershell(host, `$t = [long]${since}; $left = New-Object Collections.Generic.Stack[IO.FileSystemInfo]
if ([IO.Directory]::Exists(${quote(path)})) { $left.Push((New-Object IO.DirectoryInfo ${quote(path)})) } else { $left.Push((New-Object IO.FileInfo ${quote(path)})) }
while ($left.Count) { $e = $left.Pop(); if (-not $e.Exists -or $e.LastWriteTimeUtc.Ticks -ge $t) { 'changed'; exit 0 }
  if ($e -is [IO.DirectoryInfo] -and -not ($e.Attributes -band 1024)) { foreach ($x in $e.GetFileSystemInfos()) { $left.Push($x) } } }
'same'`, LONG)
    : sh(host, on, `a=$(find -H "$1" -newer "$2" -print) || exit 1
[ -z "$a" ] && echo same`, [path, since], LONG)).catch(() => null);
  return !(r?.code === 0 && r.stdout.trim() === "same");
}

// Whether a rename does it: from one folder to another on the same disk.
async function sameDisk(host, on, path, folder) {
  const r = onWindows(host, on)
    ? await tryPowershell(host, `if ([IO.Path]::GetPathRoot(${quote(path)}) -eq [IO.Path]::GetPathRoot(${quote(folder)})) { 'same' }`)
    : await sh(host, on, `a=$(stat -c %d -- "$1" 2>/dev/null || stat -f %d -- "$1") && b=$(stat -L -c %d -- "$2" 2>/dev/null || stat -L -f %d -- "$2") && [ "$a" = "$b" ] && echo same`, [path, folder]);
  return r.code === 0 && r.stdout.trim() === "same";
}

// Copies on one machine, without scp. Like the others: into a private folder first, and only then to its name.
async function copyWithin(host, on, file, job, update) {
  const windows = onWindows(host, on), folder = await privateFolder(host, on, folderOf(file.to, windows)), part = joinPath(folder, "part", windows);
  try {
    update({ state: "copying" });
    // /SJ and /SL: links stay links. From 4 on, robocopy's exit codes say that something is missing.
    const robocopy = (from, to) => `robocopy ${quote(from)} ${quote(to)} /E /COPY:DAT /DCOPY:DAT /SJ /SL /IS /IT /R:1 /W:1 /NFL /NDL /NJH /NJS /NP; if ($LASTEXITCODE -ge 4) { exit 1 }`;
    const step = windows
      ? (script) => runLong(host, on, ["powershell", "-NoProfile", "-NonInteractive", "-Command", `$ErrorActionPreference = 'Stop'; try { ${script} } catch { $_.Exception.GetBaseException().Message; exit 1 }; exit 0`], job, "the copy", () => {})
      : (script, args) => runLong(host, on, ["sh", "-c", script, "herdr-files", ...args], job, "the copy", async () => {
        if (file.folder || !file.size) return;
        const r = await sh(host, on, 'stat -c %s -- "$1" 2>/dev/null || stat -f %z -- "$1"', [part]).catch(() => null);
        if (r?.code === 0) update({ state: "copying", percent: Math.min(100, Math.floor(100 * Number(r.stdout) / file.size)) });
      });
    if (windows) await step(file.folder ? robocopy(file.from, part) : `[IO.File]::Copy(${quote(file.from)}, ${quote(part)})`);
    // Of a link that was picked, what it points to; links in a folder stay links.
    else await step(file.folder ? 'cp -pRH -- "$1" "$2"' : 'cp -p -- "$1" "$2"', [file.from, part]);
    if (job.cancelled) throw new Cancelled();
    if (!file.folder || !file.replace) return await finish(host, on, part, file.to, file.replace, undefined, file.folder ? "Directory" : "File");
    if (windows) await step(robocopy(part, file.to));
    // Without ".": the folder that is there keeps its own permissions.
    else await step(`${TAR}cd -- "$1" || exit 1
to=$2; set --
for p in * .[!.]* ..?*; do if [ -e "$p" ] || [ -L "$p" ]; then set -- "$@" "./$p"; fi; done
[ $# = 0 ] && exit 0
{ tar -cf - "$@" || echo failed > ../failed; } | (cd -- "$to" && tar -xpf -) && [ ! -e ../failed ]`, [part, file.to]);
  } finally {
    // robocopy keeps files read-only, and Windows then doesn't delete them.
    if (windows) await remove(host, on, [folder], true).catch(() => {});
    else await unpacked(host, on, folder);
  }
}

// Copies from one machine to another through this computer, as they may not reach each other. A folder stays packed on the way.
async function relay(host, from, to, file, job, update) {
  const windows = Boolean(host.windows), made = await temporary(host, null), here = joinPath(made, "part", windows);
  const leg = async (machine, direction, a, b, replace, share) => {
    const [r] = await transfer(host, machine, direction, [{ from: a, to: b, replace }], job, (_i, now) => {
      if (now.state === "copying") update({ ...now, left: undefined, percent: share + Math.floor((now.percent ?? 0) / 2) });
    });
    if (!r.ok) throw r.error === "Cancelled" ? new Cancelled() : new Error(r.error);
  };
  let packed = null, folder = null;
  try {
    if (file.folder) {
      update({ state: "packing" });
      packed = await pack(host, from.name, file.from);
    }
    await leg(from, "download", packed?.archive ?? file.from, here, false, 0);
    if (!packed) return void await leg(to, "send", here, file.to, file.replace, 50);
    folder = await privateFolder(host, to.name, folderOf(file.to, false));
    const archive = joinPath(folder, "part", false);
    await leg(to, "send", here, archive, false, 50);
    update({ state: "unpacking" });
    const warning = await unpack(host, to.name, folder, archive, file.to, file.replace);
    return packed.warning ?? warning;
  } finally {
    await unpacked(host, null, made);
    if (packed) await unpacked(host, from.name, packed.folder);
    if (folder) await unpacked(host, to.name, folder);
  }
}

/**
 * Copies or moves between any two machines, or on one. As `transfer`, but:
 *   from, to  machines as findMachine gives them, or null for this computer. For the same one twice { name } is enough
 *   move      deletes each original once all of it is there. It stays, with a warning, if something is missing or it was changed meanwhile
 * What `lies` says of the files must be "apart".
 */
export async function carry(host, from, to, files, job, update = () => {}, move = false) {
  const on = from?.name ?? null, into = to?.name ?? null, same = on === into;
  if (!same && !move && !(from && to)) return transfer(host, from ?? to, from ? "download" : "send", files, job, update);
  const results = files.map(() => ({ ok: false, error: "Cancelled" }));
  for (const [i, file] of files.entries()) {
    if (job.cancelled) break;
    // Done is only what is done with the original too.
    const say = (change) => { if (change.state !== "done" && change.state !== "failed") update(i, change); };
    let since = null;
    try {
      say({ state: file.folder && !same ? "packing" : "copying" });
      if (move) await mayGo(host, on, [file.from]);
      // Merged into a folder that holds the original, it could be deleted with it.
      if (move && file.folder && file.replace && (await lies(host, into, [file.to], on, folderOf(file.from, onWindows(host, on))))[0] === "around") throw new Error("a folder can't be moved over one that holds it");
      // Not to replace something on Windows: that would leave "name.old" beside the original for a moment, maybe over another file.
      if (move && same && !(file.replace && (file.folder || onWindows(host, on))) && await sameDisk(host, on, file.from, folderOf(file.to, onWindows(host, on)))) {
        if (job.cancelled) throw new Cancelled();
        await finish(host, on, file.from, file.to, file.replace, "Cannot move this", file.folder ? "Directory" : "File");
      } else {
        if (move) { since = await now(host, on); await mark(host, on, since); }
        let warning = null;
        if (same) await copyWithin(host, on, file, job, say);
        else if (from && to) warning = await relay(host, from, to, file, job, say);
        else {
          const [r] = await transfer(host, from ?? to, from ? "download" : "send", [file], job, (_i, change) => say(change));
          if (!r.ok) throw r.error === "Cancelled" ? new Cancelled() : new Error(r.error);
          warning = r.warning ?? null;
        }
        if (move && !warning) {
          say({ state: "removing" });
          if (await changed(host, on, file.from, since)) warning = "it was changed while it was copied";
          else await remove(host, on, [file.from], Boolean(file.folder)).catch((e) => { warning = String(e?.message ?? e); });
        }
        if (warning) results[i].warning = warning;
      }
      results[i] = { ok: true, ...(results[i].warning ? { warning: results[i].warning } : {}) };
      update(i, { state: "done", warning: results[i].warning ?? null });
    } catch (e) {
      const error = String(e?.message ?? e);
      results[i] = { ok: false, error };
      update(i, { state: "failed", error });
      if (e instanceof Cancelled || job.cancelled) break;
    } finally {
      if (since && !onWindows(host, on)) await unpacked(host, on, folderOf(since, false).replace(/\/$/, ""));
    }
  }
  return results;
}
