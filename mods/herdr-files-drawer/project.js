// Notes kept in a project: Markdown files in its folder .notes, where agents can read and change them too. Free of UI.
// `host` is { exec, read, write, windows }, `on` a machine or null for this one. A note is { name, text, raw, changed }: `name` is
// its file's without .md, `raw` the file as it is.

/** The most a note may have here: so much goes into one command. */
export const MOST = 90000;
const DIR = ".notes";
const bytes = (text) => text.replace(/[^\0-\x7f]/g, "xxx").length;

const quote = (s) => "'" + s.replace(/['‘’‚‛]/g, "$&$&") + "'";
const powershell = (host, script) => host.exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
  `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $h = [Environment]::GetFolderPath('UserProfile'); try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.GetBaseException().Message); exit 1 }`], { timeout: 30000 });
const sh = (host, on, script, args) => host.exec("sh", ["-c", script, "herdr-files", ...args], { on, timeout: 30000 });
const onWindows = (host, on) => !on && host.windows;
function check(r) {
  if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
  return r.stdout;
}

/** A name as a file can have it on every system. */
export function fileName(name) {
  const clean = name.replace(/[\0-\x1f\x7f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").replace(/^[\s.]+/, "").slice(0, 80).replace(/[\ud800-\udbff]$/, "").replace(/[\s.]+$/, "");
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean.split(".")[0]) ? `_${clean}` : clean || "Note";
}
/** The name, or with a number where that is taken. Case does not make a difference on every system. */
export function freeName(name, taken) {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  for (let i = 1; ; i++) { const now = i === 1 ? name : `${name} (${i})`; if (!used.has(now.toLowerCase())) return now; }
}

/** A file's text for the editor, and back as the file had it. The end of the last line is only in the file: what an agent adds there
 *  would go on in that line without it. */
export const fromFile = (raw) => raw.replace(/^\ufeff/, "").replaceAll("\r\n", "\n").replace(/\n$/, "");
export const toFile = (text, raw) => (raw?.startsWith("\ufeff") ? "\ufeff" : "") + (raw?.includes("\r\n") ? `${text}\n`.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n") : `${text}\n`);

/** The notes of the project a folder is in: { root, home, notes, big }. The project is the top of its git repository, or else the
 *  folder itself. `big`: how many are too long to be shown. */
export async function look(host, on, folder) {
  const out = check(onWindows(host, on)
    ? await powershell(host, `$o = New-Object Text.StringBuilder; function Say { foreach ($x in $args) { [void]$o.Append([string]$x).Append([char]0) } }
$p = (Get-Item -LiteralPath ([IO.Path]::Combine($h, ${quote(folder)})) -Force).FullName; $r = $p
while (-not (Test-Path -LiteralPath (Join-Path $r '.git'))) { $n = Split-Path $r; if (-not $n) { $r = $p; break }; $r = $n }
if (-not (Split-Path $r)) { $r = $h }
Say 'r' $r $h ''; $d = Join-Path $r '${DIR}'
if (Test-Path -LiteralPath $d) {
  if ((Get-Item -LiteralPath $d -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw '${DIR} is a link there, so it is not used' }
  foreach ($f in Get-ChildItem -LiteralPath $d -File -Force -Filter '*.md') { if ($f.Extension -ne '.md' -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
    if ($f.Length -gt ${MOST}) { Say 'b' $f.Name '' ''; continue }
    Say 'f' $f.Name ([DateTimeOffset]$f.LastWriteTimeUtc).ToUnixTimeSeconds() ([IO.File]::ReadAllText($f.FullName).Replace([string][char]0, '')) } }
[Console]::Out.Write($o.ToString())`)
    : await sh(host, on, `cd || exit 1
say() { printf '%s\\0%s\\0%s\\0' "$1" "$2" "$3"; }
[ -z "$1" ] || cd -- "$1" || exit 1
p=$(pwd -P); r=$p
while [ ! -e "$r/.git" ]; do n=$(dirname -- "$r"); [ "$n" != "$r" ] || { r=$p; break; }; r=$n; done
[ "$r" != / ] || r=$HOME
say r "$r" "$HOME"; printf '\\0'
d=$r/${DIR}
[ ! -L "$d" ] || { echo "${DIR} is a link there, so it is not used" >&2; exit 1; }
[ -d "$d" ] || exit 0
cd -- "$d" || exit 1
for f in *.md; do
  [ -f "$f" ] && [ ! -L "$f" ] && [ -r "$f" ] || continue
  if [ "$(wc -c < "$f")" -gt ${MOST} ]; then say b "$f" ''; printf '\\0'; continue; fi
  say f "$f" "$(stat -c %Y -- "./$f" 2>/dev/null || stat -f %m "./$f")"; tr -d '\\000' < "$f"; printf '\\0'
done`, [folder]));
  const fields = out.split("\0"), seen = { root: "", home: "", notes: [], big: 0 };
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const [kind, name, more, raw] = fields.slice(i, i + 4);
    if (kind === "r") Object.assign(seen, { root: name, home: more });
    else if (kind === "b") seen.big++;
    else seen.notes.push({ name: name.slice(0, -3), text: fromFile(raw), raw, changed: Number(more) * 1000 });
  }
  if (!seen.root) throw new Error("no folder was found");
  return seen;
}

const join = (root, ...parts) => [root.replace(/[\\/]+$/, ""), ...parts].join(root.includes("\\") ? "\\" : "/");
export const pathOf = (root, name) => join(root, DIR, `${name}.md`);

// Makes the folder. A new one is hidden from git, in the settings of this copy of the repository only, unless git leaves it out already.
async function prepare(host, on, root) {
  check(onWindows(host, on)
    ? await powershell(host, `$r = ${quote(root)}; $d = Join-Path $r '${DIR}'; if (Test-Path -LiteralPath $d) { exit 0 }
[void][IO.Directory]::CreateDirectory($d); $ErrorActionPreference = 'Continue'
if (Get-Command git -ErrorAction SilentlyContinue) { Set-Location -LiteralPath $r; $e = & git rev-parse --git-path info/exclude 2>$null
  if ($e) { & git check-ignore -q '${DIR}/x.md' 2>$null; if ($LASTEXITCODE -eq 1) { $e = [IO.Path]::Combine($r, $e); [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($e))
    $t = if ([IO.File]::Exists($e)) { [IO.File]::ReadAllText($e) } else { '' }; if ($t -and -not $t.EndsWith([string][char]10)) { $t = [string][char]10 } else { $t = '' }
    [IO.File]::AppendAllText($e, $t + '/${DIR}/' + [char]10) } } }
exit 0`)
    : await sh(host, on, `d=$1/${DIR}
[ ! -d "$d" ] || exit 0
mkdir -- "$d" || exit 1
cd -- "$1" && command -v git >/dev/null || exit 0
e=$(git rev-parse --git-path info/exclude 2>/dev/null) && [ -n "$e" ] || exit 0
git check-ignore -q ${DIR}/x.md 2>/dev/null; [ $? = 1 ] || exit 0
mkdir -p -- "$(dirname -- "$e")"
[ ! -s "$e" ] || [ -z "$(tail -c 1 -- "$e")" ] || echo >> "$e"
echo '/${DIR}/' >> "$e"
exit 0`, [root]));
}

/** Writes a note, unless its file is not any more as it was read: `old`, null for one that is not there yet. Such an error has `changed`. */
export async function write(host, on, root, name, old, raw) {
  if (bytes(raw) > MOST) throw new Error("it is too long for a project: 90 KB at most");
  const path = pathOf(root, name), changed = () => Object.assign(new Error("it was changed meanwhile"), { changed: true });
  if (old === null) await prepare(host, on, root);
  if (onWindows(host, on)) {
    // Herdr writes it, as a command can't be that long on Windows.
    try { return void await host.write(path, raw, old); } catch (e) { if ((await host.read(path)) !== old) throw changed(); throw e; }
  }
  const r = await sh(host, on, `f=$2
[ ! -L "$1/${DIR}" ] && [ ! -L "$f" ] || { echo "it is a link there" >&2; exit 1; }
if [ -n "$3" ]; then [ -f "$f" ] && [ "$(tr -d '\\000' < "$f"; echo x)" = "$4x" ] || exit 9; else [ ! -e "$f" ] || exit 9; fi
t=$(mktemp "$1/${DIR}/.herdr-files.XXXXXX") || exit 1
if [ -e "$f" ]; then cp -p -- "$f" "$t"; else chmod 644 "$t"; fi && printf %s "$5" > "$t" && mv -f -- "$t" "$f" || { rm -f -- "$t"; exit 1; }`, [root, path, old === null ? "" : "old", old ?? "", raw]);
  if (r.code === 9) throw changed();
  check(r);
}

/** Gives a note's file another name. Never replaces one. */
export async function rename(host, on, root, from, to) {
  const paths = [pathOf(root, from), pathOf(root, to)];
  check(onWindows(host, on)
    ? await powershell(host, `[IO.File]::Move(${paths.map(quote).join(", ")})`)
    : await sh(host, on, `[ ! -e "$2" ] || [ "$1" -ef "$2" ] || { echo "there is another note of that name" >&2; exit 1; }
mv -- "$1" "$2"`, paths));
}

/** Deletes a note, if it still is as it was read. The folder goes with the last thing in it. */
export async function remove(host, on, root, name, old) {
  const path = pathOf(root, name), dir = join(root, DIR), now = await host.read(path, { on });
  if (now === null) return;
  if (now.replaceAll("\0", "") !== old) throw new Error("it was changed meanwhile");
  check(onWindows(host, on) ? await powershell(host, `[IO.File]::Delete(${quote(path)}); try { [IO.Directory]::Delete(${quote(dir)}) } catch { }; exit 0`)
    : await sh(host, on, 'rm -f -- "$1" || exit 1; rmdir -- "$2" 2>/dev/null; exit 0', [path, dir]));
}
