// How much of an account's limits is used, and when they start again. Asked from each agent's own command,
// so no keys are read here, and none of these questions reaches a model. Free of UI; `host` and `on` are as in agents.js.

import { onWindows, sh, powershell, quote } from "./agents.js";

// By Herdr's key for the program: what to run, and what its answer says. `lines` go to its input;
// it is done when it has answered the one with id 2. Codex and Grok answer editors this way.
const hello = (more) => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "herdr-files", version: "1" }, ...more } });
const ASK = {
  // Without the user's hooks, plugins and servers, which would start each time.
  claude: { args: ["-p", "/usage", "--safe-mode", "--no-session-persistence"], read: claudeUsage },
  codex: { args: ["app-server"], lines: [hello(), '{"jsonrpc":"2.0","method":"initialized"}', '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read"}'], read: codexUsage },
  grok: { args: ["agent", "--no-leader", "stdio"], lines: [hello({ protocolVersion: 1, clientCapabilities: {} }), '{"jsonrpc":"2.0","id":2,"method":"_x.ai/billing","params":{}}'], read: grokUsage },
  hermes: { args: ["usage", "--json"], read: hermesUsage },
};

export const tellsUsage = (key) => Object.hasOwn(ASK, key);

const first = (text) => text.split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 300);
const time = (text) => { const at = Date.parse(text ?? ""); return Number.isFinite(at) ? at : null; };
const used = (n) => { if (typeof n !== "number" || !Number.isFinite(n)) throw new Error("Its answer has no percentage"); return Math.max(0, n); };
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
    limits.push({ name: name === "session" ? `${of ?? 5} hours` : kind ? (kind === "all models" ? "Week" : `Week, ${kind}`) : name[0].toUpperCase() + name.slice(1), used: used(Number(percent)), resets, says: when && resets === null ? when[0].trim() : null });
  }
  if (!limits.length) throw new Error(first(text.replace(/^Warning:.*$/gm, "")) ?? "It gave no answer");
  return { plan: null, limits };
}

function answer(text) {
  for (const line of text.split("\n")) {
    let it;
    try { it = JSON.parse(line); } catch { continue; }
    if (it?.id !== 2) continue;
    if (it.error) throw new Error(String(it.error.message ?? "It could not say"));
    return it.result ?? {};
  }
  throw new Error("It gave no answer");
}

export function codexUsage(text) {
  const r = answer(text), all = Object.values(r.rateLimitsByLimitId ?? {}).filter(Boolean), limits = [];
  for (const one of all.length ? all : [r.rateLimits]) for (const w of [one?.primary, one?.secondary]) if (w)
    limits.push({ name: [w.windowDurationMins ? span(w.windowDurationMins) : "Limit", one.limitName].filter(Boolean).join(", "), used: used(w.usedPercent), resets: w.resetsAt ? w.resetsAt * 1000 : null, says: null });
  return { plan: r.rateLimits?.planType ?? null, limits };
}

export function grokUsage(text) {
  const r = answer(text), c = r.config ?? {}, type = c.currentPeriod?.type ?? "";
  // It leaves out what is zero.
  if (!c.currentPeriod) return { plan: r.subscription_tier ?? null, limits: [] };
  return { plan: r.subscription_tier ?? null, limits: [{ name: /WEEK/.test(type) ? "Week" : /MONTH/.test(type) ? "Month" : "Limit", used: used(c.creditUsagePercent ?? 0), resets: time(c.currentPeriod.end), says: null }] };
}

export function hermesUsage(text) {
  let r;
  try { r = JSON.parse(text.slice(text.indexOf("{"))); } catch { throw new Error(first(text) ?? "It gave no answer"); }
  if (r.unavailable_reason) throw new Error(String(r.unavailable_reason));
  return { plan: [r.provider, r.plan].filter(Boolean).join(", ") || null, limits: (r.windows ?? []).filter((w) => typeof w.used_percent === "number").map((w) => ({ name: w.label, used: used(w.used_percent), resets: time(w.resets_at), says: w.detail || null })) };
}

/**
 * What an agent of inventory() says: { plan, limits: [{ name, used, resets, says }] }. `used` in percent, `resets` in ms or null,
 * `says` its own words. Each settings folder of Claude Code has its own account, so it is asked with that one.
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
  while ($true) {
    $t = $x.StandardOutput.ReadLineAsync(); $left = [int]($end - [DateTime]::Now).TotalMilliseconds
    if ($left -le 0 -or -not $t.Wait($left)) { throw 'It did not answer in time' }
    if ($null -eq $t.Result) { break }
    [Console]::Out.WriteLine($t.Result)
    if ($lines.Count -and $t.Result -match '"id":\\s*2\\b') { break }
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
  { printf '%s\\n' "$lines"; n=0; while [ $n -lt 100 ] && [ ! -e "$t/ended" ] && ! grep -Eq '"id": ?2[,}]' "$t/out"; do sleep 0.25; n=$((n + 1)); done; } 2>/dev/null | { "$p" "$@" > "$t/out" 2> "$t/err"; : > "$t/ended"; }
  grep -E '"id": ?2[,}]' "$t/out"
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

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "in 2 d 11 h (Fri, Jan 1, 5:00)", in this computer's time. */
export function until(at, now = Date.now()) {
  const minutes = Math.max(0, Math.round((at - now) / 60000)), d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60, w = new Date(at);
  const left = d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
  return `in ${left} (${DAYS[w.getDay()]}, ${MONTHS[w.getMonth()]} ${w.getDate()}, ${w.getHours()}:${String(w.getMinutes()).padStart(2, "0")})`;
}
