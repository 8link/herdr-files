import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { claudeUsage, claudeTime, codexUsage, grokUsage, hermesUsage, usageOf, tellsUsage, until } from "../mods/herdr-files-agents/usage.js";

const run = (cmd, args, env) => new Promise((resolve, reject) => execFile(cmd, args, { env, maxBuffer: 1e8 }, (e, stdout, stderr) => (e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr }))));
const now = Date.UTC(2026, 11, 29, 17);

test("reads Claude Code's limits", () => {
  assert.equal(claudeTime("Dec 29, 8:40pm", now), Date.UTC(2026, 11, 29, 20, 40));
  assert.equal(claudeTime("Jan 4, 2027, 11am", now), Date.UTC(2027, 0, 4, 11));
  assert.equal(claudeTime("Jan 1, 12am", now), Date.UTC(2027, 0, 1));
  assert.equal(claudeTime("tomorrow", now), null);
  assert.deepEqual(claudeUsage("Warning: x\nYou are using it\n\nCurrent session: 4% used · 1h 9m of 5h · resets Dec 29, 8:40pm (UTC)\nCurrent week (all models): 27% used · day 2 of 7 · resets Jan 4, 11am (Europe/Warsaw)\nCurrent week (Opus): 0% used\n\nLast 24h\n  99%  Review", now).limits, [
    { name: "5 hours", used: 4, resets: Date.UTC(2026, 11, 29, 20, 40), says: null },
    { name: "Week", used: 27, resets: null, says: "resets Jan 4, 11am (Europe/Warsaw)" },
    { name: "Week, Opus", used: 0, resets: null, says: null }]);
  assert.throws(() => claudeUsage("Not logged in · Please run /login"), /Not logged in/);
});

test("reads the limits of Codex, Grok and Hermes", () => {
  const codex = { primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 100 }, secondary: { usedPercent: 9, windowDurationMins: 10080, resetsAt: 200 }, planType: "plus" };
  assert.deepEqual(codexUsage(`{"id":1,"result":{}}\n${JSON.stringify({ id: 2, result: { rateLimits: codex, rateLimitsByLimitId: { codex } } })}`),
    { plan: "plus", limits: [{ name: "5 hours", used: 3, resets: 100000, says: null }, { name: "Week", used: 9, resets: 200000, says: null }] });
  assert.throws(() => codexUsage('{"id":2,"error":{"message":"log in first"}}'), /log in first/);
  assert.throws(() => codexUsage('{"id":2,"result":{"rateLimits":{"primary":{}}}}'), /no percentage/);
  assert.deepEqual(grokUsage('{"id":2,"result":{"config":{"creditUsagePercent":61.0,"currentPeriod":{"type":"USAGE_PERIOD_TYPE_WEEKLY","end":"2026-12-31T06:48:57.322+00:00"}},"subscription_tier":"SuperGrok"}}'),
    { plan: "SuperGrok", limits: [{ name: "Week", used: 61, resets: Date.UTC(2026, 11, 31, 6, 48, 57, 322), says: null }] });
  assert.deepEqual(hermesUsage('{"provider":"p","plan":null,"windows":[{"label":"Monthly","used_percent":75.0,"resets_at":"2027-01-02T20:38:40+00:00","detail":null}],"unavailable_reason":null}'),
    { plan: "p", limits: [{ name: "Monthly", used: 75, resets: Date.UTC(2027, 0, 2, 20, 38, 40), says: null }] });
  assert.throws(() => hermesUsage('{"windows":[],"unavailable_reason":"no key"}'), /no key/);
  assert.match(until(now + 59 * 3600000, now), /^in 2 d 11 h \(\w{3}, \w{3} \d+, \d+:\d\d\)$/);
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
    const at = Date.now();
    await assert.rejects(ask("codex", "codex", put("broken", "echo 'no such thing' >&2; exit 3")), /no such thing/);
    assert.ok(Date.now() - at < 5000);
    await assert.rejects(ask("claude", ".claude", put("old", "echo \"error: unknown option '--safe-mode'\" >&2; exit 1")), /Update it/);
    await assert.rejects(ask("claude", ".claude", null), /not found/);
    assert.ok(tellsUsage("grok") && !tellsUsage("opencode"));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
