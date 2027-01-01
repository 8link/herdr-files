// Which AI agents are on a machine, and what each reads when it starts: instructions, skills and
// hooks. Free of UI, and changes nothing. `host` and `on` are as in agents.js.
// Where each agent looks is from its own documentation, as of December 2026.

import { agentsOf, onWindows, sh, powershell, check, quote } from "./agents.js";

/** By Herdr's key for the program: its name and the command that starts it. Of those without `reads`
 *  only the program is known. `common`: other programs have that name too, so it counts only with the agent's folder. `signs`: files that show it was used, as its folder alone does not. */
export const KNOWN = {
  claude: { name: "Claude Code", command: "claude", reads: claude },
  codex: { name: "Codex", command: "codex", reads: codex },
  opencode: { name: "OpenCode", command: "opencode", reads: opencode },
  grok: { name: "Grok", command: "grok", reads: grok },
  hermes: { name: "Hermes", command: "hermes", reads: hermes },
  pi: { name: "Pi", command: "pi", reads: pi, common: true },
  gemini: { name: "Gemini CLI", command: "gemini", reads: gemini, signs: [".gemini/settings.json", ".gemini/GEMINI.md"] },
  copilot: { name: "Copilot CLI", command: "copilot", reads: copilot, signs: [".copilot/config.json", ".copilot/copilot-instructions.md"] },
  antigravity: { name: "Antigravity", command: "agy" },
  cursor: { name: "Cursor", command: "cursor-agent" },
  amp: { name: "Amp", command: "amp" },
  kiro: { name: "Kiro", command: "kiro-cli" },
  kimi: { name: "Kimi", command: "kimi" },
};

// What an agent reads, by file: `at` is { home, tree, above, base, has, folder }. `tree` are the folders from the
// project's top to the terminal's, `above` those over it too, and `base` the first of `tree`, or null without a project.
// `has(path)`: whether there is such a file.
// Resolves with { files: [{ path, scope, create, only }], rules: [[folder, ending, scope]], skills: [[folder, depth, scope, source]],
// hooks: [[kind, path, scope]] }. `create`: worth offering when it is missing. `only`: just to look at.
// `extensions`: what it has in place of hooks, as Pi does.
// Hook kinds: "json" a file with hooks in it, "jsons" a folder of them, "toml", "yaml", "events" Hermes' own, "code" plugins,
// "extensions" a folder of Pi's, "packages" its settings, of which only the packages and extensions named there are taken.
const first = (paths, has) => paths.find(has) ?? paths.at(-1);
const user = (path) => ({ path, scope: "user", create: true });
const each = (folders, names, scope = "project") => folders.flatMap((d) => names.map((n) => ({ path: `${d}/${n}`, scope })));
// The first of the names in every folder. The top one can be made if there is none at all.
function nearest(at, names, folders = at.tree) {
  const found = folders.map((d) => names.map((n) => `${d}/${n}`).find(at.has)).filter(Boolean);
  return found.length || !at.base ? found.map((path) => ({ path, scope: "project" })) : [{ path: `${at.base}/${names.at(-1)}`, scope: "project", create: true }];
}
const inTree = (at, folder, depth = 1) => at.tree.map((d) => [`${d}/${folder}`, depth, "project"]);

function claude(at) {
  const own = `${at.home}/${at.folder ?? ".claude"}`, names = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];
  const project = each(at.above, names).filter((f) => f.path !== `${own}/CLAUDE.md` && at.has(f.path));
  // It reads AGENTS.md only where there is no CLAUDE.md, so that is not to be made beside one.
  const instead = project.length ? [] : each(at.above, ["AGENTS.md", ".claude/AGENTS.md"]).filter((f) => at.has(f.path));
  return {
    files: [{ path: "/etc/claude-code/CLAUDE.md", scope: "system", only: true }, user(`${own}/CLAUDE.md`), ...project, ...instead,
      ...(at.base && !project.length && !instead.length ? [{ path: `${at.base}/CLAUDE.md`, scope: "project", create: true }] : [])],
    rules: [[`${own}/rules`, ".md", "user"], ...at.tree.map((d) => [`${d}/.claude/rules`, ".md", "project"])],
    skills: [[`${own}/skills`, 1, "user"], [`${own}/skills/synced`, 2, "user", "claude.ai"], ...inTree(at, ".claude/skills")],
    hooks: [["json", `${own}/settings.json`, "user"], ...at.tree.flatMap((d) => [["json", `${d}/.claude/settings.json`, "project"], ["json", `${d}/.claude/settings.local.json`, "project"]])],
    plugins: own,
  };
}

function codex(at) {
  const own = `${at.home}/.codex`;
  return {
    files: [user(first([`${own}/AGENTS.override.md`, `${own}/AGENTS.md`], at.has)), ...nearest(at, ["AGENTS.override.md", "AGENTS.md"])],
    skills: [[`${at.home}/.agents/skills`, 1, "user"], [`${own}/skills`, 1, "user"], ["/etc/codex/skills", 1, "system"], ...inTree(at, ".agents/skills")],
    hooks: [["json", "/etc/codex/hooks.json", "system"], ["json", `${own}/hooks.json`, "user"], ["toml", `${own}/config.toml`, "user"],
      ...at.tree.flatMap((d) => [["json", `${d}/.codex/hooks.json`, "project"], ["toml", `${d}/.codex/config.toml`, "project"]])],
  };
}

function opencode(at) {
  const own = `${at.home}/.config/opencode`, instead = `${at.home}/.claude/CLAUDE.md`;
  return {
    // Without a file of its own it reads Claude's, and would not any more if it got one.
    files: [user(!at.has(`${own}/AGENTS.md`) && at.has(instead) ? instead : `${own}/AGENTS.md`), ...nearest(at, ["AGENTS.md", "CLAUDE.md"]).map((f) => (f.create ? { ...f, path: `${at.base}/AGENTS.md` } : f))],
    skills: [[`${own}/skills`, 3, "user"], [`${at.home}/.claude/skills`, 1, "user"], [`${at.home}/.agents/skills`, 1, "user"],
      ...inTree(at, ".opencode/skills", 3), ...inTree(at, ".claude/skills"), ...inTree(at, ".agents/skills")],
    hooks: [["code", `${own}/plugins`, "user"], ...at.tree.map((d) => ["code", `${d}/.opencode/plugins`, "project"])],
  };
}

function grok(at) {
  const own = `${at.home}/.grok`, names = ["Agents.md", "Claude.md", "AGENT.md", "CLAUDE.md", "AGENTS.md"];
  const all = (folders, more, scope) => each(folders, [...names, ...more], scope).filter((f) => at.has(f.path));
  const mine = all([own], [], "user"), project = all(at.tree, [".claude/CLAUDE.md"], "project");
  return {
    files: [...(mine.length ? mine : [user(`${own}/AGENTS.md`)]), ...(project.length || !at.base ? project : nearest(at, ["AGENTS.md"]))],
    skills: [[`${own}/skills`, 1, "user"], [`${at.home}/.claude/skills`, 1, "user"], ...inTree(at, ".grok/skills"), ...inTree(at, ".claude/skills")],
    hooks: [["jsons", `${own}/hooks`, "user"], ["toml", `${own}/config.toml`, "user"], ...at.tree.map((d) => ["jsons", `${d}/.grok/hooks`, "project"])],
  };
}

function hermes(at) {
  const own = `${at.home}/.hermes`, here = at.tree.at(-1);
  // One kind only: its own from any folder of the project, else what is right here.
  const near = [...at.tree].reverse().flatMap((d) => [`${d}/.hermes.md`, `${d}/HERMES.md`]);
  const project = [...near, ...(here ? ["AGENTS.md", "CLAUDE.md", ".cursorrules"].map((n) => `${here}/${n}`) : [])].find(at.has) ?? (here && `${here}/AGENTS.md`);
  return {
    files: [user(`${own}/SOUL.md`), ...(project ? [{ path: project, scope: "project", create: true }] : [])],
    skills: [[`${own}/skills`, 3, "user"]],
    hooks: [["events", `${own}/hooks`, "user"], ["yaml", `${own}/config.yaml`, "user"]],
  };
}

function pi(at) {
  const own = `${at.home}/.pi/agent`, here = at.tree.at(-1), names = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];
  const mine = names.map((n) => `${own}/${n}`).find(at.has) ?? `${own}/AGENTS.md`;
  const project = at.base ? nearest(at, names, at.above).map((f) => (f.create ? { ...f, path: `${at.base}/AGENTS.md` } : f)) : [];
  // These replace or add to its own prompt: the project's instead of the user's.
  const prompts = ["SYSTEM.md", "APPEND_SYSTEM.md"].flatMap((n) => (here && at.has(`${here}/.pi/${n}`) ? [{ path: `${here}/.pi/${n}`, scope: "project" }] : at.has(`${own}/${n}`) ? [{ path: `${own}/${n}`, scope: "user" }] : []));
  return {
    files: [user(mine), ...project, ...prompts],
    skills: [[`${own}/skills`, 3, "user"], [`${at.home}/.agents/skills`, 3, "user"], ...(here ? [[`${here}/.pi/skills`, 3, "project"]] : []), ...inTree(at, ".agents/skills", 3)],
    hooks: [["extensions", `${own}/extensions`, "user"], ["packages", `${own}/settings.json`, "user"], ...(here ? [["extensions", `${here}/.pi/extensions`, "project"], ["packages", `${here}/.pi/settings.json`, "project"]] : [])],
    extensions: true,
  };
}

function gemini(at) {
  const own = `${at.home}/.gemini`;
  return {
    files: [user(`${own}/GEMINI.md`), ...nearest(at, ["GEMINI.md"])],
    skills: [[`${at.home}/.agents/skills`, 1, "user"], [`${own}/skills`, 1, "user"], ...inTree(at, ".agents/skills"), ...inTree(at, ".gemini/skills")],
    hooks: [["json", "/etc/gemini-cli/settings.json", "system"], ["json", `${own}/settings.json`, "user"], ...at.tree.map((d) => ["json", `${d}/.gemini/settings.json`, "project"])],
  };
}

function copilot(at) {
  const own = `${at.home}/.copilot`;
  const project = each(at.tree, [".github/copilot-instructions.md", "AGENTS.md", "CLAUDE.md", ".claude/CLAUDE.md", "GEMINI.md"]).filter((f) => at.has(f.path));
  return {
    files: [user(`${own}/copilot-instructions.md`), ...(project.length || !at.base ? project : nearest(at, ["AGENTS.md"]))],
    rules: [[`${own}/instructions`, ".instructions.md", "user"], ...at.tree.map((d) => [`${d}/.github/instructions`, ".instructions.md", "project"])],
    skills: [[`${own}/skills`, 1, "user"], [`${at.home}/.agents/skills`, 1, "user"], ...[".github/skills", ".claude/skills", ".agents/skills"].flatMap((d) => inTree(at, d))],
    hooks: [["jsons", `${own}/hooks`, "user"], ...at.tree.map((d) => ["jsons", `${d}/.github/hooks`, "project"])],
  };
}

const triples = (stdout) => {
  const fields = stdout.split("\0"), out = [];
  for (let i = 0; i + 2 < fields.length; i += 3) out.push(fields.slice(i, i + 3));
  return out;
};
const slashes = (path) => path?.replaceAll("\\", "/").replace(/(?<=[^/:])\/+$/, "") ?? null;

// { home, cwd, root, programs: Map of command -> path }. `cwd` is null if there is no such folder.
async function survey(host, on, cwd) {
  const commands = Object.values(KNOWN).map((a) => a.command);
  const r = check(onWindows(host, on)
    ? await powershell(host, `$o = New-Object Text.StringBuilder; function Say($k, $p, $t) { foreach ($x in $k, $p, $t) { [void]$o.Append($x).Append([char]0) } }
Say 'home' $h ''; $c = ${quote(cwd ?? "")}
if ($c -and [IO.Directory]::Exists($c)) { $c = [IO.Path]::GetFullPath($c); Say 'cwd' $c ''
  for ($d = $c; $d; $d = [IO.Path]::GetDirectoryName($d)) { if ([IO.Directory]::Exists("$d/.git") -or [IO.File]::Exists("$d/.git")) { Say 'root' $d ''; break } } }
$env:PATH += ";$h\\.local\\bin;$env:APPDATA\\npm;$h\\.bun\\bin;$h\\.opencode\\bin;$h\\.grok\\bin;$h\\.pi\\agent\\bin"
foreach ($n in ${commands.map(quote).join(", ")}) { $g = Get-Command $n -CommandType Application, ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1; if ($g) { Say 'program' $n $g.Source } }
[Console]::Out.Write($o.ToString())`)
    : await sh(host, on, `say() { printf '%s\\0%s\\0%s\\0' "$1" "$2" "$3"; }
say home "$HOME" ''
if [ -n "$1" ] && c=$(CDPATH= cd -- "$1" 2>/dev/null && pwd -P); then
  say cwd "$c" ''; d=$c
  while :; do
    if [ -e "$d/.git" ]; then say root "$d" ''; break; fi
    [ "$d" != / ] && [ -n "$d" ] || break
    d=$(dirname -- "$d")
  done
fi
shift
# A command run over SSH often does not get the PATH of the user's shell.
for d in "$HOME"/.local/bin "$HOME"/bin "$HOME"/.opencode/bin "$HOME"/.grok/bin "$HOME"/.pi/agent/bin "$HOME"/.bun/bin "$HOME"/.cargo/bin "$HOME"/.npm-global/bin "$HOME"/.volta/bin "$HOME"/.local/share/pnpm "$HOME"/Library/pnpm "$HOME"/.nvm/versions/node/*/bin /usr/local/bin /opt/homebrew/bin /snap/bin; do PATH=$PATH:$d; done
for n; do p=$(command -v "$n" 2>/dev/null) && [ -x "$p" ] && say program "$n" "$p"; done
exit 0`, [cwd ?? "", ...commands]), "Cannot look for the agents");
  const seen = { home: null, cwd: null, root: null, programs: new Map() };
  for (const [kind, name, text] of triples(r.stdout)) kind === "program" ? seen.programs.set(name, slashes(text)) : (seen[kind] = slashes(name));
  if (!seen.home) throw new Error("Cannot find the home folder");
  return seen;
}

// What the asks find, [kind, path, text] each. An ask is [kind, path]:
//   file: its size.          text: its text.                 toml, yaml: only the part with hooks.
//   skillsN: the start of every SKILL.md up to N folders down.   list:<ending>: the size of each such file.
//   texts:<ending>: their text.                              Of all but the first two, folders that start with a dot are left out.
async function gather(host, on, asks) {
  if (!asks.length) return [];
  const r = check(onWindows(host, on)
    ? await powershell(host, `$o = New-Object Text.StringBuilder; function Say($k, $p, $t) { foreach ($x in $k, $p, $t) { [void]$o.Append(([string]$x).Replace([string][char]0, '')).Append([char]0) } }
function Text($p) { $i = New-Object IO.FileInfo $p; if ($i.Length -gt 400000) { '' } else { [IO.File]::ReadAllText($p) } }
function Start-Of($p) { $r = New-Object IO.StreamReader $p; try { $b = New-Object char[] 1500; $n = $r.Read($b, 0, 1500); New-Object string $b, 0, $n } finally { $r.Close() } }
function Find($d, $end, $deep) { if (-not [IO.Directory]::Exists($d)) { return }
  foreach ($f in [IO.Directory]::GetFiles($d)) { if ($f.EndsWith($end)) { $f } }
  if ($deep -gt 0) { foreach ($s in [IO.Directory]::GetDirectories($d)) { if (-not [IO.Path]::GetFileName($s).StartsWith('.')) { Find $s $end ($deep - 1) } } } }
foreach ($ask in ${asks.map(([kind, path]) => quote(`${kind}|${path}`)).join(", ")}) { $k, $p = $ask.Split([char[]]'|', 2)
  try {
    if ($k -eq 'file') { if ([IO.File]::Exists($p)) { Say $k $p (New-Object IO.FileInfo $p).Length } }
    elseif ($k -eq 'text') { if ([IO.File]::Exists($p)) { Say $k $p (Text $p) } }
    elseif ($k -eq 'toml') { if ([IO.File]::Exists($p)) { $in = $false; Say $k $p ((@(foreach ($l in [IO.File]::ReadAllLines($p)) { if ($l -match '^\\s*\\[') { $in = $l -match '^\\s*\\[\\[?\\s*hooks\\b' }; if ($in) { $l } }) -join [char]10)) } }
    elseif ($k -eq 'yaml') { if ([IO.File]::Exists($p)) { $in = $false; Say $k $p ((@(foreach ($l in [IO.File]::ReadAllLines($p)) { if ($l -match '^[^\\s#-]') { $in = $l -match '^hooks\\s*:' }; if ($in) { $l } }) -join [char]10)) } }
    elseif ($k.StartsWith('skills')) { foreach ($f in Find $p 'SKILL.md' ([int]$k.Substring(6))) { if ([IO.Path]::GetFileName($f) -eq 'SKILL.md') { Say 'skill' $f (Start-Of $f) } } }
    elseif ($k.StartsWith('list:')) { foreach ($f in Find $p $k.Substring(5) 3) { Say 'file' $f (New-Object IO.FileInfo $f).Length } }
    elseif ($k.StartsWith('texts:')) { foreach ($f in Find $p $k.Substring(6) 5) { Say 'text' $f (Text $f) } }
  } catch { Say 'failed' $p $_.Exception.GetBaseException().Message } }
[Console]::Out.Write($o.ToString())`, 60000)
    : await sh(host, on, `say() { printf '%s\\0%s\\0' "$1" "$2"; tr -d '\\000'; printf '\\0'; }
size() { wc -c < "$1" | tr -d ' ' | say file "$1"; }
text() { if [ "$(wc -c < "$1")" -gt 400000 ]; then say text "$1" </dev/null; else say text "$1" < "$1"; fi; }
# A link to a folder is followed; one that leads back to itself ends the search there.
files() { [ -d "$1" ] && (cd -- "$1" && find -L . -name '.?*' -prune -o -type f -name "$2" -print 2>/dev/null | awk -F/ -v most="$3" 'NF - 2 <= most' | LC_ALL=C sort | head -n 500); }
for ask; do
  k=\${ask%%|*}; p=\${ask#*|}
  case $k in file|text|toml|yaml)
    [ -f "$p" ] || continue
    [ -r "$p" ] || { echo "It cannot be read" | say failed "$p"; continue; } ;;
  esac
  case $k in
    file) size "$p" ;;
    text) text "$p" ;;
    toml) awk '/^[[:space:]]*\\[/ { on = /^[[:space:]]*\\[\\[?[[:space:]]*hooks[].[:space:]]/ } on' "$p" | say toml "$p" ;;
    yaml) awk '/^[^[:space:]#-]/ { on = /^hooks[[:space:]]*:/ } on' "$p" | say yaml "$p" ;;
    skills*) files "$p" SKILL.md "\${k#skills}" | while IFS= read -r f; do f=$p/\${f#./}; [ -r "$f" ] && head -c 1500 < "$f" | say skill "$f"; done ;;
    list:*) files "$p" "*\${k#list:}" 3 | while IFS= read -r f; do f=$p/\${f#./}; [ -r "$f" ] && size "$f"; done ;;
    texts:*) files "$p" "*\${k#texts:}" 5 | while IFS= read -r f; do f=$p/\${f#./}; [ -r "$f" ] && text "$f"; done ;;
  esac
done
exit 0`, asks.map((a) => a.join("|")), 60000), "Cannot look at the agents' files");
  return triples(r.stdout).map(([kind, path, text]) => [kind, slashes(path), text]);
}

const unquoted = (s) => {
  const m = /^\s*(?:"((?:\\.|[^"\\])*)"|'((?:''|[^'])*)'|(.*?))\s*(?:\s#.*)?$/s.exec(s);
  return m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[2] !== undefined ? m[2].replaceAll("''", "'") : m[3];
};

/** { name, description } from the start of a SKILL.md. */
export function skillAbout(text) {
  const lines = text.replace(/^\ufeff/, "").split(/\r?\n/), about = {};
  if (lines[0]?.trim() !== "---") return about;
  for (let i = 1; i < lines.length && lines[i].trim() !== "---"; i++) {
    const m = /^(name|description)\s*:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    // Over several lines: those that follow, further in.
    const more = [];
    while (/^\s+\S/.test(lines[i + 1] ?? "")) more.push(lines[++i].trim());
    about[m[1]] = (/^[|>][+-]?\d?$/.test(m[2].trim()) ? more.join(" ") : unquoted([m[2], ...more].join(" "))).trim();
  }
  return about;
}

/** The hooks in a settings file's text: [{ event, matcher, run }]. `off`: the file turns them off. */
export function jsonHooks(text) {
  let all;
  // Some of these files may have comments. They are taken out, but not from inside quotes.
  try { all = JSON.parse(text); } catch { all = JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "$1").replace(/,(\s*[}\]])/g, "$1")); }
  const out = [], events = all?.hooks && typeof all.hooks === "object" ? all.hooks : {};
  const run = (h) => h.command ?? h.bash ?? h.powershell ?? h.url ?? h.prompt ?? h.tool ?? h.type;
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) for (const h of Array.isArray(g?.hooks) ? g.hooks : [g])
      if (h && typeof h === "object") out.push({ event, matcher: String(g.matcher ?? ""), run: String(run(h) ?? "") });
  }
  return { hooks: out, off: all?.disableAllHooks === true };
}

/** The hooks in the [hooks] part of a TOML file. Codex' notes on which it may run are there too, and no hooks. */
export function tomlHooks(text) {
  const out = [];
  let event = "", matcher = "";
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*\[\[?\s*hooks(?:\.([\w-]+))?((?:\.[^\]]*)?)\]/.exec(line);
    if (head) { if (head[1] && !head[2]) matcher = ""; event = head[1] ?? ""; continue; }
    if (event === "state") continue;
    const inline = /^\s*([A-Za-z]\w*)\s*=\s*\[/.exec(line);
    if (inline) { event = inline[1]; matcher = ""; }
    const value = (key) => new RegExp(`(?:^|[\\s{,])${key}\\s*=\\s*("(?:\\\\.|[^"\\\\])*"|'[^']*')`).exec(line)?.[1];
    if (value("matcher")) matcher = unquoted(value("matcher"));
    const run = value("command") ?? value("url");
    if (event && run) out.push({ event, matcher, run: unquoted(run) });
  }
  return out;
}

/** The commands in the hooks: part of Hermes' settings. Where it sends events is only counted, as those can hold keys. */
export function yamlHooks(text) {
  const out = [];
  let event = "", depth = 0, matcher = "";
  for (const line of text.split(/\r?\n/).slice(1)) {
    const m = /^(\s*)(-\s+)?([\w:.-]+?)\s*:(?:\s+(.*))?$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    if (!depth) depth = m[1].length;
    if (m[1].length === depth && !m[2]) { event = m[3]; matcher = ""; continue; }
    if (m[2]) matcher = "";
    if (m[3] === "matcher") { matcher = unquoted(m[4] ?? ""); if (out.at(-1)?.event === event && !m[2]) out.at(-1).matcher ||= matcher; }
    if (m[3] === "command") out.push({ event, matcher, run: unquoted(m[4] ?? "") });
    if (event === "outbound" && m[3] === "url") out.push({ event, matcher: "", run: "a webhook" });
  }
  return out;
}

// A folder with those above it, the top one first and without the root itself.
function upTo(path) {
  const out = [path];
  for (let at = path.lastIndexOf("/"); at > 0 && !/^[a-z]:$/i.test(path.slice(0, at)); at = path.lastIndexOf("/", at - 1)) out.push(path.slice(0, at));
  return out.reverse();
}

/** Below a folder of another, or the same. */
const within = (path, folder) => path === folder || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);
const nameOf = (path) => path.split("/").pop();
const folderOf = (path) => path.slice(0, path.lastIndexOf("/"));

/**
 * The agents of a machine: { agents, home, project }, `project` the folder read as one, or null. An agent is
 * { id, key, name, program, setup, instructions, skills, hooks, problems }:
 * `program`: where its command is, or null. `setup`: from agentsOf, or null where herdr-core's part is not handled.
 * `extensions`: whether its hooks are extensions.
 * instructions: [{ path, scope, size, only }], `size` null if it is still to be made. skills: [{ name, description, path, scope, source }].
 * hooks: [{ event, matcher, run, path, scope, source, off }]. These three are null for an agent whose files are not known.
 */
export async function inventory(host, on, cwd) {
  const [setups, seen] = await Promise.all([agentsOf(host, on), survey(host, on, cwd)]);
  const { home, programs } = seen;
  // The home folder is no project, though a terminal often is there.
  const here = seen.cwd && seen.cwd !== home && seen.cwd !== "/" ? seen.cwd : null, base = here && (seen.root ?? here);
  const above = here ? upTo(here) : [], tree = above.filter((d) => within(d, base)).slice(-20);
  const signs = Object.values(KNOWN).flatMap((a) => a.signs ?? []).map((f) => `${home}/${f}`);

  // What there may be depends on which files there are, so those first.
  const wanted = [];
  for (const [key, a] of Object.entries(KNOWN)) if (a.reads) {
    const every = { home, tree, above, base, folder: ".claude" };
    for (const answer of [false, true]) a.reads({ ...every, has: (p) => { wanted.push(p); return answer; } }).files.forEach((f) => wanted.push(f.path));
    if (key === "claude") for (const s of setups) if (s.key === key) wanted.push(`${home}/${s.ruleFile}`);
  }
  const sizes = new Map((await gather(host, on, [...new Set([...wanted, ...signs])].map((p) => ["file", p]))).filter(([kind]) => kind === "file").map(([, path, size]) => [path, Number(size) || 0]));
  const has = (path) => sizes.has(path);

  const agents = [];
  for (const [key, a] of Object.entries(KNOWN)) {
    const mine = setups.filter((s) => s.key === key), program = (!a.common || mine.length ? programs.get(a.command) : null) ?? null;
    if (!mine.length && !program && !a.signs?.some((f) => has(`${home}/${f}`))) continue;
    for (const setup of mine.length ? mine : [null]) {
      const folder = key === "claude" && setup ? folderOf(setup.ruleFile) : undefined;
      agents.push({ id: folder ?? key, key, name: setup?.name ?? a.name, program, setup, plan: a.reads?.({ home, tree, above, base, has, folder }) ?? null });
    }
  }

  const asks = new Map(), ask = (kind, path) => asks.set(`${kind}|${path}`, [kind, path]);
  const asked = { json: "text", jsons: "texts:.json", toml: "toml", yaml: "yaml", events: "texts:HOOK.yaml", packages: "text" };
  for (const { plan } of agents) if (plan) {
    for (const [folder, ending] of plan.rules ?? []) ask(`list:${ending}`, folder);
    for (const [folder, depth] of plan.skills) ask(`skills${depth}`, folder);
    for (const [kind, path] of plan.hooks) if (kind === "code") for (const e of [".js", ".ts", ".mjs"]) ask(`list:${e}`, path);
      else if (kind === "extensions") for (const e of [".js", ".ts", "package.json"]) ask(`list:${e}`, path); else ask(asked[kind], path);
    if (plan.plugins) { ask("text", `${plan.plugins}/plugins/installed_plugins.json`); ask("skills5", `${plan.plugins}/plugins/synced`); ask("texts:hooks.json", `${plan.plugins}/plugins/synced`); }
  }
  const found = await gather(host, on, [...asks.values()]);

  // Claude Code's plugins lie where its list says.
  const json = (path) => { try { return JSON.parse(found.find(([k, p]) => k === "text" && p === path)?.[2] ?? "null"); } catch { return null; } };
  for (const { plan } of agents) if (plan?.plugins) {
    const on = Object.assign({}, ...plan.hooks.filter(([kind]) => kind === "json").map(([, path]) => json(path)?.enabledPlugins ?? {}));
    plan.installed = [];
    for (const [id, installs] of Object.entries(json(`${plan.plugins}/plugins/installed_plugins.json`)?.plugins ?? {})) {
      const it = (Array.isArray(installs) ? installs : [installs]).filter((i) => i?.installPath && (!i.projectPath || (here && within(here, slashes(i.projectPath))))).at(-1);
      if (it && on[id] !== false) plan.installed.push({ name: id.split("@")[0], path: slashes(it.installPath), scope: it.projectPath ? "project" : "user" });
    }
  }
  const plugged = new Map(agents.flatMap(({ plan }) => plan?.installed ?? []).flatMap((p) => [[`s${p.path}`, ["skills1", `${p.path}/skills`]], [`h${p.path}`, ["text", `${p.path}/hooks/hooks.json`]]]));
  found.push(...await gather(host, on, [...plugged.values()]));

  return { home, project: base, agents: agents.map(({ plan, ...agent }) => (plan ? { ...agent, extensions: plan.extensions === true, ...filled(plan, found, sizes) } : { ...agent, instructions: null, skills: null, hooks: null, problems: [] })) };
}

// The plan with what was found.
function filled(plan, found, sizes) {
  const instructions = [], skills = [], hooks = [], problems = [], paths = new Set(), known = new Set();
  const add = (path, scope, size, only = false) => {
    // Where capitals make no difference, AGENTS.md and Agents.md are one file.
    const same = `${path.toLowerCase()} ${size}`;
    if (paths.has(same)) return;
    paths.add(same);
    instructions.push({ path, scope, size, only });
  };
  for (const f of plan.files) if (sizes.has(f.path) || f.create) add(f.path, f.scope, sizes.get(f.path) ?? null, f.only);
  for (const [folder, ending, scope] of plan.rules ?? []) for (const [kind, path, size] of found) if (kind === "file" && path.endsWith(ending) && within(path, folder)) add(path, scope, Number(size) || 0);

  const skill = (path, text, scope, source) => {
    const about = skillAbout(text), it = { name: about.name || nameOf(folderOf(path)), description: about.description ?? "", path, scope, source: source ?? null };
    // One is often linked into the folders of several agents.
    const same = `${it.name}\n${it.description}\n${scope === "project"}`;
    if (known.has(same)) return;
    known.add(same);
    skills.push(it);
  };
  // One made on claude.ai has an id for a name.
  const plugin = (path) => { const name = nameOf(folderOf(path)).replace(/~.*$/, ""); return /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(name) ? "claude.ai" : name; };
  const parsed = (path, scope, source, work) => {
    try {
      const { hooks: list, off } = work();
      for (const h of list) hooks.push({ ...h, path, scope, source: source ?? null, off: off ?? false });
    } catch { problems.push(`${path} could not be read for its hooks`); }
  };
  const depth = (path, folder) => path.slice(folder.length + 1).split("/").length - 2;
  for (const [folder, most, scope, source] of plan.skills) for (const [kind, path, text] of found)
    if (kind === "skill" && within(path, folder) && depth(path, folder) >= 0 && depth(path, folder) < most) skill(path, text, scope, source);
  for (const [how, place, scope] of plan.hooks) for (const [kind, path, text] of found) {
    if (how === "code") { if (kind === "file" && folderOf(path) === place) parsed(path, scope, null, () => ({ hooks: [{ event: "Plugin", matcher: "", run: nameOf(path) }] })); }
    else if (how === "extensions") { if (kind === "file" && extension(path, place, found)) parsed(path, scope, null, () => ({ hooks: [{ event: "Extension", matcher: "", run: extension(path, place, found) }] })); }
    else if (how === "packages") { if (kind === "text" && path === place && text.trim()) parsed(path, scope, null, () => ({ hooks: packagesOf(text) })); }
    else if (how === "jsons" ? kind === "text" && folderOf(path) === place : how === "events" ? kind === "text" && within(path, place) : kind === (how === "json" ? "text" : how) && path === place)
      parsed(path, scope, null, () => (how === "toml" ? { hooks: tomlHooks(text) } : how === "yaml" ? { hooks: yamlHooks(text) } : how === "events" ? { hooks: [{ event: eventsOf(text), matcher: "", run: `${folderOf(path)}/handler.py` }] } : text.trim() ? jsonHooks(text) : { hooks: [] }));
    if (kind === "failed" && path === place) problems.push(`${path}: ${text.trim()}`);
  }
  if (plan.plugins) {
    const synced = `${plan.plugins}/plugins/synced`;
    for (const [kind, path, text] of found) {
      const p = plan.installed.find((i) => within(path, i.path));
      if (p && kind === "skill") skill(path, text, p.scope, `${p.name} plugin`);
      if (p && kind === "text") parsed(path, p.scope, `${p.name} plugin`, () => jsonHooks(text));
      if (within(path, synced) && kind === "skill" && nameOf(folderOf(folderOf(path))) === "skills") skill(path, text, "user", `${plugin(folderOf(folderOf(path)))} plugin`);
      if (within(path, synced) && kind === "text") parsed(path, "user", `${plugin(folderOf(path))} plugin`, () => jsonHooks(text));
    }
    // Turned off in one of its files, they are all off.
    if (hooks.some((h) => h.off)) for (const h of hooks) h.off = true;
  }
  skills.sort((a, b) => (a.scope === "project" ? 0 : 1) - (b.scope === "project" ? 0 : 1) || a.name.localeCompare(b.name));
  return { instructions, skills, hooks, problems: [...new Set(problems)] };
}

// The name of the extension of Pi a file starts: one right in the folder, or a folder in it with an index file or a package's.
function extension(path, place, found) {
  const parts = within(path, place) ? path.slice(place.length + 1).split("/") : [], [name, file] = parts;
  if (parts.length === 1) return /\.(js|ts)$/.test(name) ? name : null;
  const starts = ["package.json", "index.ts", "index.js"];
  if (parts.length !== 2 || name === "node_modules" || !starts.includes(file)) return null;
  // Once for each folder.
  return starts.find((f) => found.some(([kind, p]) => kind === "file" && p === `${place}/${name}/${f}`)) === file ? `${name}/` : null;
}

function packagesOf(text) {
  const all = JSON.parse(text.replace(/^\ufeff/, "")), named = (x) => (typeof x === "string" ? x : x?.source);
  // An address may have a password in it.
  const list = (x, event) => (Array.isArray(x) ? x.map(named).filter((s) => typeof s === "string" && !/^[-!]/.test(s)).map((s) => ({ event, matcher: "", run: s.replace(/\/\/[^/@]*@/, "//") })) : []);
  return [...list(all?.packages, "Package"), ...list(all?.extensions, "Extension")];
}

const eventsOf = (text) => [...text.matchAll(/^\s*-\s*([\w:*]+)\s*$/gm)].map((m) => m[1]).join(", ") || "Event";

/** Herdr's terminals with an agent in them on a machine, by the agent's key: Map of key -> [{ address, name, icon, tint, status, cwd }]. */
export function sessionsOf(terminals, on) {
  const out = new Map();
  for (const t of terminals) {
    const slash = t.address?.indexOf("/") ?? -1, where = slash > 0 ? t.address.slice(0, slash) : null;
    // An agent that has not reported anything yet is only known by its program.
    if (where !== on || !(t.program?.agent || KNOWN[t.program?.key]) || (t.state && t.state !== "live")) continue;
    const list = out.get(t.program.key) ?? out.set(t.program.key, []).get(t.program.key);
    list.push({ address: t.address, name: t.program.name, icon: t.program.icon, tint: t.program.tint, status: t.status ?? null, cwd: t.cwd ?? null });
  }
  return out;
}
