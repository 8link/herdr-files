// How full a disk is and what takes the space, free of UI. The installer copies this
// file into its copy of the tab bar too, as a mod cannot import from another one.
// `host`: { exec, windows }, as in file-transfer's transfer.js. `on`: a machine, null for this one.

const quote = (s) => "'" + s.replace(/['‘’‚‛]/g, "$&$&") + "'";

async function run(host, on, script, args, timeout) {
  const r = !on && host.windows
    ? await host.exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.GetBaseException().Message); exit 1 }`], { timeout })
    : await host.exec("sh", ["-c", script, "herdr-files", ...args], { on, timeout });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `Cannot read the disk (exit ${r.code})`);
  return r.stdout;
}

// A relative path is from the home folder, and none is the home folder.
const ENTER = `p=\${1:-$HOME}
case $p in /*) ;; *) p=$HOME/$p ;; esac
CDPATH= cd -- "$p" || exit 1
`;
const windowsEnter = (path) => `$p = ${quote(path)}; if ($p -match '^[A-Za-z]:$') { $p += '\\' }; ` +
  "$p = [IO.Path]::GetFullPath([IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'), $p)); ";

/** The disk a folder is on: { name, free, total } in bytes, or null if the system does not say. `free`: for this user. */
export async function diskOf(host, on, folder) {
  if (!on && host.windows)
    // Shares of other computers are no drives.
    return windowsDrives(await run(host, on, `${windowsEnter(folder)}$r = [IO.Path]::GetPathRoot($p); if (-not $r.StartsWith('\\\\')) { $d = New-Object IO.DriveInfo $r; '{0} {1} {2}' -f $d.AvailableFreeSpace, $d.TotalSize, $d.Name }`, [], 30000))[0] ?? null;
  return parseDf(await run(host, on, `${ENTER}LC_ALL=C df -Pk .`, [folder], 30000))[0] ?? null;
}

/** All disks of a machine, without what only looks like one: memory, containers, system images. */
export async function disksOf(host, on) {
  if (!on && host.windows)
    return windowsDrives(await run(host, on, "foreach ($d in [IO.DriveInfo]::GetDrives()) { if ($d.IsReady) { '{0} {1} {2}' -f $d.AvailableFreeSpace, $d.TotalSize, $d.Name } }", [], 30000));
  // df fails if any one disk does, but still lists the others.
  const seen = new Set();
  return parseDf(await run(host, on, "LC_ALL=C df -Pk 2>/dev/null; exit 0", [], 30000))
    .filter((d) => d.name === "/" || (/[/:]/.test(d.device) && !/^\/dev\/loop/.test(d.device) &&
      !/^\/(boot|dev|etc|proc|run|snap|sys|usr\/lib\/wsl|usr\/lib\/modules|var\/lib\/(docker|containers|snapd)|private\/var\/vm|System\/Volumes)(\/|$)/.test(d.name)))
    .sort((a, b) => a.name.length - b.name.length)
    // The same disk mounted in several places.
    .filter((d) => !seen.has(d.device) && seen.add(d.device))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const windowsDrives = (out) => [...out.matchAll(/^(\d+) (\d+) (.+?)\r?$/gm)].filter((m) => Number(m[2])).map((m) => ({ name: m[3], free: Number(m[1]), total: Number(m[2]) }));

/** The answer of `df -Pk`. Names may hold spaces, so a line is read from the numbers before the percentage. */
export function parseDf(text) {
  return text.split("\n").flatMap((line) => {
    const m = /^(.*?)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+\d+%\s+(\/.*)$/.exec(line);
    // Part of a disk can be kept for root: then what is used and free does not add up to all of it.
    return m && Number(m[2]) ? [{ device: m[1], name: m[5], free: Math.max(0, Number(m[4])) * 1024, total: Number(m[2]) * 1024 }] : [];
  });
}

// How many levels of folders one measuring tells apart, and how many folders at most.
const DEPTH = 4, MOST = 5000;

/** What takes the space in a folder, on its own disk: { path, sizes, cut, partial }, for `inside`.
 *  `sizes`: bytes by folder, "" the folder itself, else like "src/ui". `cut`: the smallest folders are
 *  left out. `partial`: some of it could not be read. Links are not followed. */
export async function measure(host, on, folder) {
  const timeout = 600000, sizes = new Map();
  if (!on && host.windows) {
    const out = await run(host, on, `${windowsEnter(folder)}if ($p.Length -gt [IO.Path]::GetPathRoot($p).Length) { $p = $p.TrimEnd('\\', '/') }
$sizes = New-Object 'Collections.Generic.Dictionary[string,long]'; $sizes[''] = 0; $bad = 0
$first = New-Object IO.DirectoryInfo $p; [void]$first.GetFileSystemInfos()
$todo = New-Object Collections.Stack; $todo.Push(@($first, @('')))
while ($todo.Count) {
  $dir, $in = $todo.Pop(); $in = @($in); $sum = [long]0
  try { foreach ($e in $dir.GetFileSystemInfos()) {
    if ($e -isnot [IO.DirectoryInfo]) { $sum += $e.Length; continue }
    if ($e.Attributes -band 1024) { continue }
    if ($in.Count -le ${DEPTH}) { $k = $in[-1] + '/' + $e.Name; $sizes[$k] = 0; $todo.Push(@($e, ($in + $k))) } else { $todo.Push(@($e, $in)) }
  } } catch { $bad = 1 }
  foreach ($k in $in) { $sizes[$k] += $sum }
}
$o = New-Object Text.StringBuilder; [void]$o.Append($p).Append([char]0).Append($bad).Append([char]0).Append($sizes.Count)
foreach ($e in ($sizes.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First ${MOST})) { [void]$o.Append([char]0).Append($e.Key).Append([char]0).Append($e.Value) }
[Console]::Out.Write($o.ToString())`, [], timeout);
    const [path, bad, count, ...rest] = out.split("\0");
    for (let i = 0; i + 1 < rest.length; i += 2) sizes.set(rest[i].slice(1), Number(rest[i + 1]));
    return { path, sizes, cut: Number(count) > MOST, partial: bad === "1" };
  }
  // du fails if anything could not be read, but still counts the rest. Biggest first, so what is cut is small.
  const out = await run(host, on, `${ENTER}d=$(pwd -P && printf x) || exit 1
printf '%s\\0' "$d"
{ nice du -xk -d ${DEPTH} . 2>/dev/null || echo bad; } | LC_ALL=C sort -rn | awk 'NR <= ${MOST} || $0 == "bad" { print } END { if (NR > ${MOST}) print "cut" }'`, [folder], timeout);
  const [marked, list] = out.split("\0"), lines = (list ?? "").split("\n");
  for (const line of lines) {
    const m = /^(\d+)\t\.(?:\/(.+))?$/.exec(line);
    if (m) sizes.set(m[2] ?? "", Number(m[1]) * 1024);
  }
  if (!sizes.has("")) throw new Error("Cannot measure this folder");
  return { path: marked.slice(0, -2), sizes, cut: lines.includes("cut"), partial: lines.includes("bad") };
}

/** One folder of what `measure` found: { size, folders: [{ name, size }], files }, biggest first.
 *  `files`: what is right in it. Null if it is too deep to be known. */
export function inside(measured, folder) {
  const depth = folder ? folder.split("/").length : 0, size = measured.sizes.get(folder);
  if (size === undefined || depth >= DEPTH) return null;
  const start = folder ? `${folder}/` : "", folders = [];
  for (const [path, size] of measured.sizes)
    if (path && path.startsWith(start) && !path.includes("/", start.length)) folders.push({ name: path.slice(start.length), size });
  folders.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  return { size, folders, files: Math.max(0, size - folders.reduce((sum, f) => sum + f.size, 0)) };
}

/** The top folder of the git checkout a folder is in, else the folder itself. */
export async function projectFolder(host, on, folder) {
  const r = await host.exec("git", ["-C", folder, "rev-parse", "--show-toplevel"], { on, timeout: 30000 }).catch(() => null);
  return (r?.code === 0 && r.stdout.replace(/\r?\n$/, "")) || folder;
}

/** 1536 -> "1.5 KB" */
export function sizeText(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let n = bytes, unit = 0;
  while (n >= 999.5 && unit < units.length - 1) { n /= 1024; unit++; }
  return `${unit && n < 9.95 ? n.toFixed(1) : Math.round(n)} ${units[unit]}`;
}

/** Whether a disk is nearly full. A tenth of a big one is still plenty. */
export const isLow = ({ free, total }) => free < total / 10 && free < 20 * 1024 ** 3;
