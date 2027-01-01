// How much of an account's limits is used, and when they start again. Asked from each agent's own command,
// so no keys are read here, and none of these questions reaches a model. Free of UI; `host` and `on` are as in agents.js.

import { onWindows, sh, powershell, quote } from "./agents.js";

// By Herdr's key for the program: what to run, and what its answer says. `lines` go to its input;
// it is done when it has answered the one with id 2, and 3 if there is one. An older one may not know that, so it is not waited for long. Codex and Grok answer editors this way.
const hello = (more) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "herdr-files", version: "1" }, ...more } });
const ASK = {
  // Without the user's hooks, plugins and servers, which would start each time.
  claude: { args: ["-p", "/usage", "--safe-mode", "--no-session-persistence"], read: claudeUsage },
  codex: { args: ["app-server"], lines: [hello(), '{"jsonrpc":"2.0","method":"initialized"}', '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read"}', '{"jsonrpc":"2.0","id":3,"method":"account/usage/read"}'], read: codexUsage },
  grok: { args: ["agent", "--no-leader", "stdio"], lines: [hello({ protocolVersion: 1, clientCapabilities: {} }), '{"jsonrpc":"2.0","id":2,"method":"_x.ai/billing","params":{}}'], read: grokUsage },
  hermes: { args: ["usage", "--json"], read: hermesUsage },
};

export const tellsUsage = (key) => Object.hasOwn(ASK, key);

const first = (text) => text.split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 300);
const time = (text) => { const at = Date.parse(text ?? ""); return Number.isFinite(at) ? at : null; };
const used = (n) => { if (typeof n !== "number" || !Number.isFinite(n)) throw new Error("Its answer has no percentage"); return Math.max(0, n); };
const HOUR = 3600000, WEEK = 168 * HOUR;
const span = (minutes) => (minutes === 10080 ? "Week" : minutes >= 40000 && minutes <= 45000 ? "Month" : minutes % 1440 === 0 ? `${minutes / 1440} days` : minutes % 60 === 0 ? `${minutes / 60} hours` : `${minutes} minutes`);

/** "Jan 4, 2027, 11am" or "Dec 29, 8:40pm", in UTC. Without a year it is the next such day. */
export function claudeTime(text, now = Date.now()) {
  const m = /^([A-Z][a-z]{2}) (\d+)(?:, (\d{4}))?(?:,| at) (\d+)(?::(\d+))?\s*([ap]m)$/.exec(text);
  const month = m ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m[1]) : -1;
  if (month < 0) return null;
  const at = (year) => Date.UTC(year, month, Number(m[2]), (Number(m[4]) % 12) + (m[6] === "pm" ? 12 : 0), Number(m[5] ?? 0));
  if (m[3]) return at(Number(m[3]));
  const year = new Date(now).getUTCFullYear();
  return at(year) < now - 86400000 ? at(year + 1) : at(year);
}

export function claudeUsage(text, now = Date.now()) {
  const limits = [];
  for (const [, name, percent, rest] of text.matchAll(/^Current ([^:\n]+): (\d+(?:\.\d+)?)% used(.*)$/gm)) {
    const when = /resets (.+?)(?: \(([^)]+)\))?\s*$/.exec(rest), resets = when && (when[2] === "UTC" ? claudeTime(when[1], now) : null);
    const of = / of (\d+)h\b/.exec(rest)?.[1], kind = /^week \((.+)\)$/.exec(name)?.[1];
    // A time it can't read is shown as it is.
    limits.push({ name: name === "session" ? `${of ?? 5} hours` : kind ? (kind === "all models" ? "Week" : `Week, ${kind}`) : name[0].toUpperCase() + name.slice(1), used: used(Number(percent)), resets, says: when && resets === null ? when[0].trim() : null, lasts: name === "session" ? (of ?? 5) * HOUR : kind ? WEEK : null });
  }
  if (!limits.length) throw new Error(first(text.replace(/^Warning:.*$/gm, "")) ?? "It gave no answer");
  return { plan: null, limits, more: claudeMore(text) };
}

// What it says about where the usage comes from: a line at the start is a heading of those moved in below it.
function claudeMore(text) {
  const more = [], at = text.search(/^What's contributing/m);
  if (at < 0) return more;
  for (const line of text.slice(at).split("\n").slice(1)) {
    if (!line.trim()) continue;
    if (/^\s/.test(line) && more.length) more.at(-1).lines.push(line.trim().replace(/ {2,}/, "  "));
    else more.push({ title: line.trim(), lines: [] });
  }
  return more;
}

function answer(text, id = 2) {
  for (const line of text.split("\n")) {
    let it;
    try { it = JSON.parse(line); } catch { continue; }
    if (it?.id !== id) continue;
    if (it.error) throw new Error(String(it.error.message ?? "It could not say"));
    return it.result ?? {};
  }
  throw new Error("It gave no answer");
}

export function codexUsage(text) {
  const r = answer(text), all = Object.values(r.rateLimitsByLimitId ?? {}).filter(Boolean), limits = [];
  for (const one of all.length ? all : [r.rateLimits]) for (const w of [one?.primary, one?.secondary]) if (w)
    limits.push({ name: [w.windowDurationMins ? span(w.windowDurationMins) : "Limit", one.limitName].filter(Boolean).join(", "), used: used(w.usedPercent), resets: w.resetsAt ? w.resetsAt * 1000 : null, says: null, lasts: w.windowDurationMins ? w.windowDurationMins * 60000 : null });
  const credits = r.rateLimits?.credits, spare = r.rateLimitResetCredits?.availableCount, lines = [];
  if (credits?.unlimited) lines.push("Credits: unlimited");
  else if (credits?.hasCredits) lines.push(`Credits left: ${credits.balance}`);
  if (spare > 0) lines.push(`Early resets left: ${spare}`);
  return { plan: r.rateLimits?.planType ?? null, limits, more: lines.length ? [{ title: "Credits", lines }] : [], tokens: codexTokens(text) };
}

// { total, peak, streak, days: [{ date, tokens }] }, or null from one that does not count them. A day without any is left out.
function codexTokens(text) {
  let r;
  try { r = answer(text, 3); } catch { return null; }
  const n = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null), s = r.summary ?? {};
  const days = (r.dailyUsageBuckets ?? []).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d?.startDate) && n(d.tokens) !== null).map((d) => ({ date: d.startDate, tokens: d.tokens }));
  return n(s.lifetimeTokens) === null && !days.length ? null : { total: n(s.lifetimeTokens), peak: n(s.peakDailyTokens), streak: n(s.currentStreakDays), days };
}

/** The last `n` days up to today, also those without any. */
export function lastDays(days, n, now = Date.now()) {
  const by = new Map(days.map((d) => [d.date, d.tokens]));
  return Array.from({ length: n }, (_x, i) => { const date = new Date(now - (n - 1 - i) * 86400000).toISOString().slice(0, 10); return { date, tokens: by.get(date) ?? 0 }; });
}

/** 156556205 -> "157 M" */
export function countText(n) {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= size * 0.9995) return `${n / size < 9.95 ? (n / size).toFixed(1) : Math.round(n / size)} ${unit}`;
  return String(n);
}

export function grokUsage(text) {
  const r = answer(text), c = r.config ?? {}, type = c.currentPeriod?.type ?? "";
  const start = time(c.currentPeriod?.start), end = time(c.currentPeriod?.end);
  // It leaves out what is zero.
  if (!c.currentPeriod) return { plan: r.subscription_tier ?? null, limits: [], more: [] };
  return { plan: r.subscription_tier ?? null, limits: [{ name: /WEEK/.test(type) ? "Week" : /MONTH/.test(type) ? "Month" : "Limit", used: used(c.creditUsagePercent ?? 0), resets: end, says: null, lasts: start !== null && end > start ? end - start : null }], more: [] };
}

// Hermes tells no lengths, only names that differ by provider.
function hermesLasts({ label, resets_at }, provider) {
  const end = time(resets_at), hours = /\b(\d+) ?-?h(ours?)?\b/i.exec(label)?.[1];
  if (hours) return hours * HOUR;
  if (/session/i.test(label) || (provider === "opencode-go" && /rolling/i.test(label))) return 5 * HOUR;
  if (/week/i.test(label)) return WEEK;
  if (!/month/i.test(label) || end === null) return null;
  const start = new Date(end);
  start.setUTCMonth(start.getUTCMonth() - 1);
  return end - start;
}

/** How much of a limit's time has passed, 0 to 1, or null if that is not known. */
export const passed = ({ resets, lasts }, now = Date.now()) => (resets && lasts ? Math.min(1, Math.max(0, 1 - (resets - now) / lasts)) : null);

export function hermesUsage(text) {
  let r;
  try { r = JSON.parse(text.slice(text.indexOf("{"))); } catch { throw new Error(first(text) ?? "It gave no answer"); }
  if (r.unavailable_reason) throw new Error(String(r.unavailable_reason));
  const lines = (r.details ?? []).filter((d) => typeof d === "string" && d.trim());
  return { more: lines.length ? [{ title: "Details", lines }] : [], plan: [r.provider, r.plan].filter(Boolean).join(", ") || null, limits: (r.windows ?? []).filter((w) => typeof w.used_percent === "number").map((w) => ({ name: w.label, used: used(w.used_percent), resets: time(w.resets_at), says: w.detail || null, lasts: hermesLasts(w, r.provider) })) };
}

/**
 * What an agent of inventory() says: { plan, limits: [{ name, used, resets, says, lasts }], more: [{ title, lines }], tokens }. `used` in percent,
 * `resets` and `lasts`, how long such a period is, in ms or null, `says` and `more` its own words, `tokens` see codexTokens(). Each settings folder of Claude Code has its own account, so it is asked with that one.
 */
export async function usageOf(host, on, agent) {
  const { args, lines = [], read } = ASK[agent.key];
  if (!agent.program) throw new Error("Its command was not found");
  const folder = agent.key === "claude" && agent.id !== ".claude" && agent.id !== "claude" ? agent.id : "";
  const r = onWindows(host, on)
    ? await powershell(host, `$env:TZ = 'UTC'; $env:CLAUDE_CONFIG_DIR = ${folder ? `[IO.Path]::GetFullPath([IO.Path]::Combine($h, ${quote(folder)}))` : "$null"}
$p = ${quote(agent.program.replaceAll("/", "\\"))}; $a = ${quote(args.join(" "))}; $lines = @(${lines.map(quote).join(", ")})
# npm makes both. Its .ps1 holds the input back until that ends.
if ($p -match '\\.ps1$' -and [IO.File]::Exists(($p -replace '\\.ps1$', '.cmd'))) { $p = $p -replace '\\.ps1$', '.cmd' }
$env:PATH += ';' + [IO.Path]::GetDirectoryName($p)
$i = New-Object Diagnostics.ProcessStartInfo; $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.WorkingDirectory = $h
$i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true; $i.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
switch -regex ($p) {
  '\\.ps1$' { $i.FileName = (Get-Process -Id $PID).Path; $i.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $p + '" ' + $a }
  '\\.(cmd|bat)$' { $i.FileName = $env:ComSpec; $i.Arguments = '/d /s /c ""' + $p + '" ' + $a + '"' }
  default { $i.FileName = $p; $i.Arguments = $a } }
# Else a console set to UTF-8 puts a mark before the first line, which the program does not understand.
try { [Console]::InputEncoding = [Text.UTF8Encoding]::new($false) } catch { }
$x = [Diagnostics.Process]::Start($i); $err = $x.StandardError.ReadToEndAsync(); $end = [DateTime]::Now.AddSeconds(25)
try {
  foreach ($l in $lines) { $x.StandardInput.WriteLine($l) }
  if ($lines.Count) { $x.StandardInput.Flush() } else { $x.StandardInput.Close() }
  $first = $false; $second = -not ($lines -match '"id":3,')
  while ($true) {
    $t = $x.StandardOutput.ReadLineAsync(); $left = [int]($end - [DateTime]::Now).TotalMilliseconds
    if ($left -le 0 -or -not $t.Wait($left)) { if ($first) { break }; throw 'It did not answer in time' }
    if ($null -eq $t.Result) { break }
    [Console]::Out.WriteLine($t.Result)
    if (-not $lines.Count) { continue }
    if (-not $first -and $t.Result -match '"id":\\s*2\\b') { $first = $true; $end = [DateTime]::Now.AddSeconds(5) }
    if ($t.Result -match '"id":\\s*3\\b') { $second = $true }
    if ($first -and $second) { break }
  }
} finally {
  if ($lines.Count) { try { $x.StandardInput.Close() } catch { } }
  if (-not $x.WaitForExit(2000)) { & taskkill.exe /T /F /PID $x.Id 2>&1 | Out-Null }
}
if ($err.Wait(1000)) { [Console]::Error.Write($err.Result) }`, 40000)
    : await sh(host, on, `cd || exit 1
p=$1 lines=$2; [ -z "$3" ] && unset CLAUDE_CONFIG_DIR || export CLAUDE_CONFIG_DIR="$HOME/$3"
shift 3; export TZ=UTC PATH="$PATH:$(dirname -- "$p")"
t=$(mktemp -d) || exit 1
trap 'rm -rf -- "$t"' EXIT
# Its input stays open until it has answered, for 25 seconds at most. Closing it ends the program.
if [ -n "$lines" ]; then
  : > "$t/out"
  { printf '%s\\n' "$lines"; n=0; while [ $n -lt 100 ] && [ ! -e "$t/ended" ] && ! grep -Eq '"id": ?2[,}]' "$t/out"; do sleep 0.25; n=$((n + 1)); done
    case $lines in *'"id":3,'*) n=0; while [ $n -lt 20 ] && [ ! -e "$t/ended" ] && ! grep -Eq '"id": ?3[,}]' "$t/out"; do sleep 0.25; n=$((n + 1)); done ;; esac; } 2>/dev/null | { "$p" "$@" > "$t/out" 2> "$t/err"; : > "$t/ended"; }
  grep -E '"id": ?[23][,}]' "$t/out"
else
  "$p" "$@" < /dev/null 2> "$t/err"
fi
head -c 2000 "$t/err" >&2
exit 0`, [agent.program, lines.join("\n"), folder, ...args], 40000);
  try { return read(r.stdout.replaceAll("\r\n", "\n")); }
  catch (e) {
    const why = first(r.stderr.replace(/\x1b\[[0-9;]*m/g, ""));
    // An older one does not know the question.
    if (/unknown option|unrecognized|invalid choice|unexpected argument/i.test(why ?? "")) throw new Error("This version cannot tell. Update it and try again");
    throw r.stdout.trim() ? e : new Error(why ?? e.message);
  }
}

/** When to ask an agent again that did not answer `fails` times in a row: after a minute, then ever later, at most after `often`. */
export const again = (fails, often) => (fails ? Math.min(often, 60000 * 2 ** (fails - 1)) : often);

/** What is kept of an answer, to show while there is no newer one, for so long at most. */
export const KEEP = 7 * 24 * HOUR;
export const kept = ({ said, read }) => ({ said: said.tokens ? { ...said, tokens: { ...said.tokens, days: said.tokens.days.slice(-31) } } : said, read });

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "15:02" of today, else "Dec 31, 15:02". */
export function clock(at, now = Date.now()) {
  const d = new Date(at), time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now).toDateString() ? time : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${time}`;
}

/** "in 2 d 11 h (Fri, Jan 1, 5:00)", in this computer's time. */
export function until(at, now = Date.now()) {
  const minutes = Math.max(0, Math.round((at - now) / 60000)), d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60, w = new Date(at);
  const left = d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
  return `in ${left} (${DAYS[w.getDay()]}, ${MONTHS[w.getMonth()]} ${w.getDate()}, ${w.getHours()}:${String(w.getMinutes()).padStart(2, "0")})`;
}
