// Whether the AI agents on a machine know how to reach each other through herdr-core, and
// setting that up. Free of UI: `host` is { exec, windows }, `on` a machine or null for this one.

const START = "<!-- herdr-files agents: start. Written by the Agents window of herdr-files, which can remove it. -->";
const END = "<!-- herdr-files agents: end -->";

/** What agents are told, in the file each reads in every project. */
export const RULE = `## Other AI agents (herdr-core)

When I ask you to pass, send or hand something to another AI agent, or to ask it something ("give this to Codex",
"let Claude review it", in any language), do it through herdr-core, with its \`hc\` command. Don't ask me how.
This holds when \`$HC_TERMINAL_ID\` is set, which is your own address.

1. \`hc ls --table\` lists the agents. Take the one in our workspace: WHERE starts with the same name as in
   \`hc get $HC_TERMINAL_ID\`. Never one of another workspace. If several fit, ask me which.
2. None there? Start it: \`hc run --bg --cwd "$PWD" codex --no-daemon "<message>"\` (or \`claude\`, \`grok\`, \`opencode\`, without that option).
3. Else \`hc send <address> "<message>"\`. It has not seen our conversation, so give the goal, the paths, whether it may
   change files, and: report with \`hc send <your address>\` when done or stuck.
4. \`hc wait <address>\`, then tell me the result.

Don't use \`codex exec\`, \`claude -p\` or subagents of your own for this. Everything else about hc: \`hc --skill\`.`;

/** herdr-core's own skill, as its makers have agents install it (Apache-2.0). */
export const SKILL = "---\nname: herdr-core\ndescription: \"Use herdr-core (its CLI is hc) whenever you want sub-agents, to talk to or coordinate other agents, run background tasks or servers, run long-running commands, read or control terminals, or work on another machine; also to show or arrange things in the Herdr window or build Herdr mods and layouts. Prefer it over your own sub-agent tool, shell '&', nohup or tmux.\"\n---\n\nThis skill is for herdr-core, whose command is `hc`. It is not `herdr`,\nthe older terminal multiplexer: that has its own `herdr` command and skill.\nUse `hc` here, never `herdr`.\n\nIf `$HC_TERMINAL_ID` is set, you're running inside herdr-core: use hc.\nIf not, ask the user once this session whether to use hc for this work.\n\nBefore using hc, run `hc --skill` and follow it.\nFor the Herdr window (spaces, tabs, layouts, mods, what's shown),\nrun `herdr-app --skill`.\n";

const BLOCK = `${START}\n${RULE}\n${END}`;

/** An agent's instructions with ours in them: put in, or brought up to date. */
export function withRule(text) {
  const rest = withoutRule(text);
  return rest.trim() ? `${rest.replace(/\s+$/, "")}\n\n${BLOCK}\n` : `${BLOCK}\n`;
}

/** The same without ours. Everything else stays as it is. */
export function withoutRule(text) {
  const from = text.indexOf(START), to = text.indexOf(END, from);
  if (from < 0 || to < 0) return text;
  const before = text.slice(0, from), after = text.slice(to + END.length).replace(/^\r?\n/, "");
  return after ? before + after : before.replace(/\n\s*$/, "\n");
}

export const hasRule = (text) => Boolean(text?.replaceAll("\r\n", "\n").includes(BLOCK));

export const quote = (s) => "'" + s.replace(/['‘’‚‛]/g, "$&$&") + "'";
export const powershell = (host, script, timeout = 30000) => host.exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
  `$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $h = [Environment]::GetFolderPath('UserProfile'); try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.GetBaseException().Message); exit 1 }`], { timeout });
export const sh = (host, on, script, args = [], timeout = 30000) => host.exec("sh", ["-c", script, "herdr-files", ...args], { on, timeout });
export const onWindows = (host, on) => !on && host.windows;
export function check(r, what) {
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${what} (exit ${r.code})`);
  return r;
}

const SKILL_FILE = "skills/herdr-core/SKILL.md";
const FOLDERS = [".codex", ".grok", ".config/opencode", ".hermes", ".pi/agent"];
// What Pi reads in every project: the first of these that is there.
const PI = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"].map((n) => `.pi/agent/${n}`);
const FILES = [".codex/AGENTS.md", ".codex/AGENTS.override.md", ".config/opencode/AGENTS.md", `.agents/${SKILL_FILE}`, `.codex/${SKILL_FILE}`, `.grok/${SKILL_FILE}`, `.hermes/${SKILL_FILE}`, `.pi/agent/${SKILL_FILE}`, ...PI];

// { claude: [folders], folders: Set, files: Map of path -> text, shared }, all from the home folder.
async function look(host, on) {
  const r = check(onWindows(host, on)
    ? await powershell(host, `$o = New-Object Text.StringBuilder; function Say($k, $p, $t) { foreach ($x in $k, $p, $t) { [void]$o.Append($x).Append([char]0) } }
function Text($p) { $f = [IO.Path]::Combine($h, $p); if ([IO.File]::Exists($f)) { Say 'f' $p ([IO.File]::ReadAllText($f)) } }
foreach ($d in Get-ChildItem -LiteralPath $h -Directory -Force -Filter '.claude*') { if (($d.Name -eq '.claude' -or $d.Name -like '.claude-*') -and ([IO.Directory]::Exists("$($d.FullName)/projects") -or [IO.File]::Exists("$($d.FullName)/settings.json"))) { Say 'c' $d.Name ''; Text "$($d.Name)/CLAUDE.md"; Text "$($d.Name)/${SKILL_FILE}" } }
foreach ($d in ${FOLDERS.map(quote).join(", ")}) { if ([IO.Directory]::Exists([IO.Path]::Combine($h, $d))) { Say 'd' $d '' } }
foreach ($p in ${FILES.map(quote).join(", ")}) { Text $p }
$c = "$h/.codex/config.toml"; $off = [IO.File]::Exists($c) -and [IO.File]::ReadAllText($c) -match '(?m)^\\s*daemon_auto_start\\s*=\\s*false'
if ([IO.Directory]::Exists("$h/.codex/app-server-daemon")) { Say 's' $(if ($off) { 'off' } else { 'on' }) '' }
[Console]::Out.Write($o.ToString())`)
    : await sh(host, on, `cd || exit 1
say() { printf '%s\\0%s\\0%s\\0' "$1" "$2" "$3"; }
text() { [ -f "$1" ] || return 0; [ -r "$1" ] || { echo "Cannot read ~/$1" >&2; exit 1; }; printf 'f\\0%s\\0' "$1"; cat -- "$1" || exit 1; printf '\\0'; }
for d in .claude .claude-*; do
  if [ -d "$d/projects" ] || [ -f "$d/settings.json" ]; then say c "$d" ''; text "$d/CLAUDE.md"; text "$d/${SKILL_FILE}"; fi
done
for d in ${FOLDERS.join(" ")}; do [ ! -d "$d" ] || say d "$d" ''; done
for p; do text "$p"; done
# Only whether the setting is there: this file can hold keys.
if [ -d .codex/app-server-daemon ]; then
  s=on; ! grep -Eq '^[[:space:]]*daemon_auto_start[[:space:]]*=[[:space:]]*false' .codex/config.toml 2>/dev/null || s=off
  r=; ! pgrep -u "$(id -u)" -f '[a]pp-server .*--managed-daemon' >/dev/null 2>&1 || r=running
  say s $s "$r"
fi
exit 0`, FILES), "Cannot look at the agents' settings");
  const fields = r.stdout.split("\0"), seen = { claude: [], folders: new Set(), files: new Map(), shared: null };
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const [kind, name, text] = fields.slice(i, i + 3);
    if (kind === "c") seen.claude.push(name);
    else if (kind === "d") seen.folders.add(name);
    else if (kind === "f") seen.files.set(name, text);
    else if (kind === "s") seen.shared = { auto: name === "on", running: text === "running" };
  }
  // Where capitals make no difference, these are one file.
  for (const p of PI) if (p.endsWith(".MD") && seen.files.get(p) === seen.files.get(p.replace(/MD$/, "md"))) seen.files.delete(p);
  return seen;
}

/**
 * The agents set up on a machine: [{ key, name, skill, rule, ruleFile, skillFile, server }].
 * `skill`: has herdr-core's skill. `rule`: is told when to use it; null if it has no file for that.
 * `server`, of Codex: "on" while it runs commands in one server that all its terminals share, so
 * herdr-core takes them all for the terminal that started it; "ends" when only the running one is left.
 */
export async function agentsOf(host, on) {
  const { claude, folders, files, shared } = await look(host, on);
  const has = (...folder) => folder.some((f) => files.has(`${f}/${SKILL_FILE}`));
  const told = (file) => hasRule(files.get(file));
  const out = claude.map((f) => ({ key: "claude", name: f === ".claude" ? "Claude Code" : `Claude Code (~/${f})`, skill: has(f), skillFile: `${f}/${SKILL_FILE}`, rule: told(`${f}/CLAUDE.md`), ruleFile: `${f}/CLAUDE.md` }));
  if (folders.has(".codex")) {
    // Codex reads the other one instead when it is there.
    const file = files.get(".codex/AGENTS.override.md")?.trim() ? ".codex/AGENTS.override.md" : ".codex/AGENTS.md";
    out.push({ key: "codex", name: "Codex", skill: has(".agents", ".codex"), skillFile: `.agents/${SKILL_FILE}`, rule: told(file), ruleFile: file, server: !shared ? null : shared.auto ? "on" : shared.running ? "ends" : null });
  }
  if (folders.has(".config/opencode")) {
    // Without a file of its own it reads Claude's, and would not any more if it got one.
    const file = files.has(".config/opencode/AGENTS.md") || !claude.includes(".claude") ? ".config/opencode/AGENTS.md" : ".claude/CLAUDE.md";
    out.push({ key: "opencode", name: "OpenCode", skill: has(".agents", ".claude"), skillFile: `.agents/${SKILL_FILE}`, rule: told(file), ruleFile: file });
  }
  if (folders.has(".grok")) out.push({ key: "grok", name: "Grok", skill: has(".grok", ".claude"), skillFile: `.grok/${SKILL_FILE}`, rule: null, ruleFile: null });
  if (folders.has(".hermes")) out.push({ key: "hermes", name: "Hermes", skill: has(".hermes"), skillFile: `.hermes/${SKILL_FILE}`, rule: null, ruleFile: null });
  if (folders.has(".pi/agent")) {
    const file = PI.find((f) => files.has(f)) ?? ".pi/agent/AGENTS.md";
    out.push({ key: "pi", name: "Pi", skill: has(".agents", ".pi/agent"), skillFile: `.agents/${SKILL_FILE}`, rule: told(file), ruleFile: file });
  }
  Object.defineProperty(out, "files", { value: files });
  return out;
}

export const isReady = (agent) => agent.skill && agent.rule !== false && !agent.server;

// So much goes into a command: on Windows all of it, elsewhere each part.
const fits = (host, on, text) => (onWindows(host, on) ? text.length <= 12000 : text.replace(/[^\0-\x7f]/g, "xxx").length <= 90000);
/** Whether a text can be saved. On this computer Herdr itself can write a longer one. */
export const canSave = (host, on, text) => (onWindows(host, on) && host.write ? text.length <= 500000 : fits(host, on, text));

/** Writes a file, by its full path or from the home folder, unless it is no longer as it was read (`old`, undefined if it was not there).
 *  Links stay links. With `keep`, what it replaces is kept first: resolves with where, or null. */
export async function save(host, on, path, old, text, keep = false) {
  const shown = /^(\/|[a-z]:)/i.test(path) ? path : `~/${path}`, direct = onWindows(host, on) && host.write && !fits(host, on, `${old ?? ""}${text}`);
  if (!canSave(host, on, text)) throw new Error(`${shown} is too long to change here`);
  // Named after the file's whole path, and only the last 50 stay.
  const r = check(onWindows(host, on)
    ? await powershell(host, `$f = [IO.Path]::Combine($h, ${quote(path)}); $kept = ''
$now = if ([IO.File]::Exists($f)) { [IO.File]::ReadAllText($f) } else { $null }
${direct ? "" : `$was = ${old === undefined ? "$null" : quote(old)}
if ($now -cne $was) { throw 'It was changed meanwhile. Try again' }`}
if (${keep ? "$true" : "$false"} -and $null -ne $now) { $k = [IO.Path]::Combine([Environment]::GetFolderPath('LocalApplicationData'), 'herdr-files', 'backups'); [void][IO.Directory]::CreateDirectory($k)
  $kept = [IO.Path]::Combine($k, [DateTime]::Now.ToString('yyyyMMdd-HHmmss-fff') + ($f -replace '[\\/:]+', '%')); [IO.File]::Copy($f, $kept)
  Get-ChildItem -LiteralPath $k -File | Sort-Object Name -Descending | Select-Object -Skip 50 | ForEach-Object { [IO.File]::Delete($_.FullName) } }
${direct ? "" : `[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($f)); $new = "$f.herdr-files"
[IO.File]::WriteAllText($new, ${quote(text)}, [Text.UTF8Encoding]::new($false))
if ($null -ne $now -and ([IO.File]::GetAttributes($f) -band [IO.FileAttributes]::ReparsePoint)) { [IO.File]::Copy($new, $f, $true); [IO.File]::Delete($new) } elseif ($null -eq $now) { [IO.File]::Move($new, $f) } else { [IO.File]::Replace($new, $f, [NullString]::Value) }`}
[Console]::Out.Write($kept)`)
    : await sh(host, on, `cd || exit 1
f=$1
if [ -e "$f" ]; then now=$(cat -- "$f" && echo x) || exit 1; else now=; fi
[ "$now" = "$2" ] || { echo "It was changed meanwhile. Try again" >&2; exit 1; }
if [ -L "$f" ]; then f=$(readlink -f -- "$f") || exit 1; fi
kept=
if [ -n "$4" ] && [ -e "$f" ]; then
  k=\${XDG_STATE_HOME:-$HOME/.local/state}/herdr-files/backups
  mkdir -p -- "$k" && chmod 700 "$k" || exit 1
  name=$(printf %s "$f" | tr / %); kept=$k/$(date +%Y%m%d-%H%M%S)-$$$name
  cp -- "$f" "$kept" && chmod 600 "$kept" || exit 1
  ls -1 "$k" | LC_ALL=C sort -r | tail -n +51 | while IFS= read -r x; do rm -f -- "$k/$x"; done
fi
d=$(dirname -- "$f"); mkdir -p -- "$d" && t=$(mktemp "$d/.herdr-files.XXXXXX") || exit 1
if [ -e "$f" ]; then cp -p -- "$f" "$t"; else chmod 644 "$t"; fi && printf %s "$3" > "$t" && mv -f -- "$t" "$f" || { rm -f -- "$t"; exit 1; }
printf %s "$kept"`,
      [path, old === undefined ? "" : `${old}x`, text, keep ? "keep" : ""]), `Cannot write ${shown}`);
  if (direct) await host.write(path, text, old ?? null);
  return r.stdout || null;
}

/** Gives every agent of a machine the skill and the rule, and Codex a server of its own per terminal. */
export async function connect(host, on) {
  const agents = await agentsOf(host, on), done = new Set();
  const put = async (path, text) => {
    if (done.has(path)) return;
    done.add(path);
    await save(host, on, path, agents.files.get(path), text);
  };
  for (const a of agents) {
    if (!a.skill) await put(a.skillFile, SKILL);
    if (a.rule === false) await put(a.ruleFile, withRule(agents.files.get(a.ruleFile) ?? ""));
  }
  if (agents.some((a) => a.server === "on")) await separateCodex(host, on);
}

// With Codex's own command, as it knows how to change its settings.
async function separateCodex(host, on) {
  check(onWindows(host, on)
    ? await powershell(host, "$ErrorActionPreference = 'Continue'; & codex features disable daemon_auto_start 2>$null | Out-Null; if ($LASTEXITCODE) { throw 'Codex did not take the setting daemon_auto_start' }", 60000)
    : await sh(host, on, `PATH=$PATH:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin
command -v codex >/dev/null || { echo "Cannot find the codex command" >&2; exit 1; }
codex features disable daemon_auto_start >/dev/null 2>&1 || { echo "Codex did not take the setting daemon_auto_start. Update Codex, or start it with: codex --no-daemon" >&2; exit 1; }`, [], 60000), "Cannot change Codex's settings");
}

/** Takes the rule out of all files again. The skill and Codex's setting stay. */
export async function disconnect(host, on) {
  const { files } = await agentsOf(host, on);
  for (const [path, text] of files) if (text.includes(START)) await save(host, on, path, text, withoutRule(text));
}
