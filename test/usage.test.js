import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { claudeUsage, claudeTime, codexUsage, grokUsage, hermesUsage, usageOf, tellsUsage, until, passed, again, kept, clock, lastDays, countText } from "../mods/herdr-files-agents/usage.js";

const run = (cmd, args, env) => new Promise((resolve, reject) => execFile(cmd, args, { env, maxBuffer: 1e8 }, (e, stdout, stderr) => (e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr }))));
const now = Date.UTC(2026, 11, 29, 17), H = 3600000;

test("reads Claude Code's limits", () => {
  assert.equal(claudeTime("Dec 29, 8:40pm", now), Date.UTC(2026, 11, 29, 20, 40));
  assert.equal(claudeTime("Jan 4, 2027, 11am", now), Date.UTC(2027, 0, 4, 11));
  assert.equal(claudeTime("Jan 1, 12am", now), Date.UTC(2027, 0, 1));
  assert.equal(claudeTime("tomorrow", now), null);
  assert.deepEqual(claudeUsage("Warning: x\nYou are using it\n\nCurrent session: 4% used · 1h 9m of 5h · resets Dec 29, 8:40pm (UTC)\nCurrent week (all models): 27% used · day 2 of 7 · resets Jan 4, 11am (Europe/Warsaw)\nCurrent week (Opus): 0% used\n\nLast 24h\n  99%  Review", now).limits, [
    { name: "5 hours", used: 4, resets: Date.UTC(2026, 11, 29, 20, 40), says: null, lasts: 5 * H },
    { name: "Week", used: 27, resets: null, says: "resets Jan 4, 11am (Europe/Warsaw)", lasts: 168 * H },
    { name: "Week, Opus", used: 0, resets: null, says: null, lasts: 168 * H }]);
  assert.deepEqual(claudeUsage("Current session: 4% used\n\nWhat's contributing to your usage?\nApproximate\n\nLast 24h · 3 sessions\n  90%  Review\n  Top skills: /x 2%\n").more,
    [{ title: "Approximate", lines: [] }, { title: "Last 24h · 3 sessions", lines: ["90%  Review", "Top skills: /x 2%"] }]);
  assert.throws(() => claudeUsage("Not logged in · Please run /login"), /Not logged in/);
});

test("reads the limits of Codex, Grok and Hermes", () => {
  const codex = { primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 100 }, secondary: { usedPercent: 9, windowDurationMins: 10080, resetsAt: 200 }, planType: "plus" };
  assert.deepEqual(codexUsage(`{"id":1,"result":{}}\n${JSON.stringify({ id: 2, result: { rateLimits: codex, rateLimitsByLimitId: { codex } } })}`),
    { plan: "plus", limits: [{ name: "5 hours", used: 3, resets: 100000, says: null, lasts: 5 * H }, { name: "Week", used: 9, resets: 200000, says: null, lasts: 168 * H }], more: [], tokens: null });
  assert.throws(() => codexUsage('{"id":2,"error":{"message":"log in first"}}'), /log in first/);
  assert.throws(() => codexUsage('{"id":2,"result":{"rateLimits":{"primary":{}}}}'), /no percentage/);
  assert.deepEqual(grokUsage('{"id":2,"result":{"config":{"creditUsagePercent":61.0,"currentPeriod":{"type":"USAGE_PERIOD_TYPE_WEEKLY","start":"2026-12-24T06:48:57.322+00:00","end":"2026-12-31T06:48:57.322+00:00"}},"subscription_tier":"SuperGrok"}}'),
    { plan: "SuperGrok", limits: [{ name: "Week", used: 61, resets: Date.UTC(2026, 11, 31, 6, 48, 57, 322), says: null, lasts: 168 * H }], more: [] });
  assert.deepEqual(hermesUsage('{"provider":"p","plan":null,"windows":[{"label":"Monthly","used_percent":75.0,"resets_at":"2027-01-02T20:38:40+00:00","detail":null}],"unavailable_reason":null}'),
    { plan: "p", limits: [{ name: "Monthly", used: 75, resets: Date.UTC(2027, 0, 2, 20, 38, 40), says: null, lasts: 31 * 24 * H }], more: [] });
  assert.throws(() => hermesUsage('{"windows":[],"unavailable_reason":"no key"}'), /no key/);
  assert.deepEqual([["Rolling window", "opencode-go"], ["Rolling window", "x"], ["Current session", "x"], ["Weekly", "x"]].map(([label, provider]) => hermesUsage(JSON.stringify({ provider, windows: [{ label, used_percent: 1 }] })).limits[0].lasts), [5 * H, null, 5 * H, 168 * H]);
  assert.deepEqual([[now + H, 5 * H], [now + 9 * H, 5 * H], [now - H, 5 * H], [now, null], [null, H]].map(([resets, lasts]) => passed({ resets, lasts }, now)), [0.8, 0, 1, null, null]);
  assert.match(until(now + 59 * 3600000, now), /^in 2 d 11 h \(\w{3}, \w{3} \d+, \d+:\d\d\)$/);
});

test("reads Codex's tokens", () => {
  const all = (three) => `${JSON.stringify(three)}\n{"id":2,"result":{"rateLimits":{"credits":{"hasCredits":true,"balance":"12"}}}}`;
  const said = codexUsage(all({ id: 3, result: { summary: { lifetimeTokens: 4379638376, peakDailyTokens: 5, currentStreakDays: null }, dailyUsageBuckets: [{ startDate: "2026-12-28", tokens: 7 }, { startDate: "x", tokens: 1 }] } }));
  assert.deepEqual(said, { plan: null, limits: [], more: [{ title: "Credits", lines: ["Credits left: 12"] }], tokens: { total: 4379638376, peak: 5, streak: null, days: [{ date: "2026-12-28", tokens: 7 }] } });
  assert.equal(codexUsage(all({ id: 3, error: { message: "unknown method" } })).tokens, null);
  assert.deepEqual(lastDays(said.tokens.days, 3, now), [{ date: "2026-12-27", tokens: 0 }, { date: "2026-12-28", tokens: 7 }, { date: "2026-12-29", tokens: 0 }]);
  assert.deepEqual([0, 999, 1000, 21450384, 999900000, 4379638376].map(countText), ["0", "999", "1.0 K", "21 M", "1.0 B", "4.4 B"]);
});

test("asks each account, and ends the program", { skip: process.platform === "win32" && "needs sh" }, async () => {
  const home = fs.mkdtempSync(join(os.tmpdir(), "hf it's ")), put = (name, text) => { fs.writeFileSync(join(home, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 }); return join(home, name); };
  const host = { windows: false, exec: (cmd, args) => run(cmd, args, { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: "/elsewhere" }) };
  try {
    const claude = put("claude", 'case "$CLAUDE_CONFIG_DIR" in "") n=1 ;; "$HOME/.claude-two") n=2 ;; *) n=9 ;; esac\n[ "$TZ $1 $2" = "UTC -p /usage" ] && echo "Current session: $n% used"');
    const ask = (key, id, program) => usageOf(host, null, { key, id, program });
    assert.equal((await ask("claude", ".claude", claude)).limits[0].used, 1);
    assert.equal((await ask("claude", ".claude-two", claude)).limits[0].used, 2);
    const codex = put("codex", `read a; echo '{"id":1,"result":{}}'; read b; read c; case $c in *rateLimits*) echo '{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":7,"windowDurationMins":300}}}}' ;; esac; while read d; do :; done; echo over > "$HOME/over"`);
    assert.equal((await ask("codex", "codex", codex)).limits[0].used, 7);
    assert.ok(fs.existsSync(join(home, "over")));
    // The second answer may come first, late, or not at all.
    const both = (more) => put("both", `read a; read b; read c; read d; ${more}; while read e; do :; done`), two = `echo '{"id":2,"result":{"rateLimits":{"primary":{"usedPercent":7}}}}'`, three = `echo '{"id":3,"result":{"summary":{"lifetimeTokens":5}}}'`;
    assert.equal((await ask("codex", "codex", both(`${three}; sleep 1; ${two}`))).tokens.total, 5);
    assert.equal((await ask("codex", "codex", both(`${two}; sleep 1; ${three}`))).tokens.total, 5);
    const none = await ask("codex", "codex", both(two));
    assert.deepEqual([none.limits[0].used, none.tokens], [7, null]);
    const at = Date.now();
    await assert.rejects(ask("codex", "codex", put("broken", "echo 'no such thing' >&2; exit 3")), /no such thing/);
    assert.ok(Date.now() - at < 5000);
    await assert.rejects(ask("claude", ".claude", put("old", "echo \"error: unknown option '--safe-mode'\" >&2; exit 1")), /Update it/);
    await assert.rejects(ask("claude", ".claude", null), /not found/);
    assert.ok(tellsUsage("grok") && !tellsUsage("opencode"));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("asks an agent that did not answer again sooner, and keeps its last answer", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 20].map((n) => again(n, 600000) / 60000), [10, 1, 2, 4, 8, 10, 10]);
  const days = Array.from({ length: 90 }, (_, i) => ({ date: String(i), tokens: i }));
  assert.deepEqual(kept({ said: { limits: [], tokens: { total: 1, days } }, read: 5, busy: true }), { said: { limits: [], tokens: { total: 1, days: days.slice(-31) } }, read: 5 });
  const now = new Date(2026, 11, 31, 16, 3).getTime();
  assert.deepEqual([clock(now, now), clock(now - 86400000, now)], ["16:03", "Dec 30, 16:03"]);
});
