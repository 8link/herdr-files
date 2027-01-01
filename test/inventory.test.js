import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join, dirname } from "node:path";
import { execFile } from "node:child_process";
import { save, canSave } from "../mods/herdr-files-agents/agents.js";
import { inventory, sessionsOf, skillAbout, jsonHooks, tomlHooks, yamlHooks } from "../mods/herdr-files-agents/inventory.js";

const run = (cmd, args, env) => new Promise((resolve, reject) => execFile(cmd, args, { env, maxBuffer: 1e8 }, (e, stdout, stderr) => (e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr }))));
const pwsh = await run("pwsh", ["-v"], process.env).then(() => true, () => false);

test("reads what a skill is for", () => {
  assert.deepEqual(skillAbout("---\nname: a\ndescription: \"Say \\\"hi\\\": now\"\n---\nname: no"), { name: "a", description: 'Say "hi": now' });
  assert.deepEqual(skillAbout("---\r\ndescription: >-\r\n  one\r\n  two\r\nname: 'it''s'\r\n---\r\n"), { description: "one two", name: "it's" });
  assert.deepEqual(skillAbout("---\ndescription: plain text\n  goes on\nother: x\n---"), { description: "plain text goes on" });
  assert.deepEqual(skillAbout("# No head"), {});
});

test("reads hooks from settings", () => {
  assert.deepEqual(jsonHooks(`{ // mine
    "env": { "KEY": "https://secret" }, "disableAllHooks": true,
    "hooks": { "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "a // b" }, { "type": "http", "url": "http://x" },] }], "sessionStart": [{ "type": "command", "bash": "c" }] } }`),
    { hooks: [{ event: "PreToolUse", matcher: "Bash", run: "a // b" }, { event: "PreToolUse", matcher: "Bash", run: "http://x" }, { event: "sessionStart", matcher: "", run: "c" }], off: true });
  assert.deepEqual(jsonHooks("{}"), { hooks: [], off: false });
  assert.throws(() => jsonHooks("{"));
  assert.deepEqual(tomlHooks(`[[hooks.PreToolUse]]\nmatcher = "Bash|Edit"\n  [[hooks.PreToolUse.hooks]]\n  type = "command"\n  command = '/opt/x "y"' # why\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand = "z"\n[hooks.state."a:b"]\ntrusted_hash = "q"\n[hooks]\nSessionStart = [{ hooks = [{ type = "command", command = "s" }] }]`),
    [{ event: "PreToolUse", matcher: "Bash|Edit", run: '/opt/x "y"' }, { event: "Stop", matcher: "", run: "z" }, { event: "SessionStart", matcher: "", run: "s" }]);
  assert.deepEqual(yamlHooks(`hooks:\n  pre_tool_call:\n    - matcher: "terminal"\n      command: "~/a.sh --x"\n      timeout: 5\n    - command: b\n  outbound:\n    - url: https://x/?key=secret\n`),
    [{ event: "pre_tool_call", matcher: "terminal", run: "~/a.sh --x" }, { event: "pre_tool_call", matcher: "", run: "b" }, { event: "outbound", matcher: "", run: "a webhook" }]);
});

test("counts Herdr's terminals with an agent, by machine", () => {
  const t = (address, key, state = "live") => ({ address, state, status: "idle", cwd: "/x", program: { key, name: key, icon: null, tint: true, agent: false } });
  const all = [t("t1", "claude"), t("t2", "claude"), t("t3", "shell"), t("t4", "codex", "exited"), { ...t("t5", "new-one"), program: { key: "new-one", agent: true } }, t("vps/t1", "codex")];
  assert.deepEqual([...sessionsOf(all, null)].map(([k, l]) => [k, l.length]), [["claude", 2], ["new-one", 1]]);
  assert.deepEqual([...sessionsOf(all, "vps")].map(([k, l]) => [k, l.length]), [["codex", 1]]);
});

for (const windows of [false, true])
  test(`finds agents and what they read${windows ? " (PowerShell)" : ""}`, { skip: process.platform === "win32" ? "needs a home folder of its own" : windows && !pwsh }, async () => {
    const home = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), "hf it's "))), at = (p) => join(home, p);
    const put = (p, text = "x") => { fs.mkdirSync(dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), text); };
    const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: at("local"), XDG_STATE_HOME: "", XDG_DATA_HOME: at("local"), PATH: `${at("bin")}:/usr/bin:/bin:${dirname(process.execPath)}` };
    const exe = (await run("which", ["pwsh"], process.env).catch(() => ({ stdout: "" }))).stdout.trim();
    const host = { windows, exec: (cmd, args) => run(cmd === "powershell" ? exe : cmd, args, env) };
    const rel = (path) => (path.startsWith(`${home}/`) ? path.slice(home.length + 1) : path);
    const shown = (a) => a.instructions.filter((f) => f.scope !== "system").map((f) => `${rel(f.path)}${f.size === null ? " new" : ""}`);
    const get = async (cwd) => { const r = await inventory(host, null, cwd); return { ...r, by: Object.fromEntries(r.agents.map((a) => [a.id, a])) }; };
    try {
      put("bin/codex", "#!/bin/sh\n");
      fs.chmodSync(at("bin/codex"), 0o755);
      fs.mkdirSync(at("local"));
      put(".claude/settings.json", JSON.stringify({ env: { TOKEN: "secret" }, enabledPlugins: { "off@m": false }, hooks: { Stop: [{ hooks: [{ type: "command", command: "ding" }] }] } }));
      put(".claude/CLAUDE.md", "me");
      put(".claude/rules/deep/style.md");
      put(".claude/skills/one/SKILL.md", "---\nname: one\ndescription: First\n---\n");
      put(".claude/skills/.trash/gone/SKILL.md");
      put(".claude/skills/synced/id/web/SKILL.md", "---\nname: web\n---\n");
      for (const name of ["good", "off"]) { put(`plugged/${name}/skills/s/SKILL.md`, `---\nname: from-${name}\n---`); put(`plugged/${name}/hooks/hooks.json`, `{"hooks":{"PreToolUse":[{"hooks":[{"command":"${name}"}]}]}}`); }
      put(".claude/plugins/installed_plugins.json", JSON.stringify({ version: 2, plugins: Object.fromEntries(["good", "off"].map((n) => [`${n}@m`, [{ scope: "user", installPath: at(`plugged/${n}`) }]])) }));
      put(".codex/config.toml", "key = \"secret\"\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand = \"c\"\n[other]\ncommand = \"no\"\n");
      put(".gemini/other/x");
      fs.mkdirSync(at("work/app/.git"), { recursive: true });
      put("work/app/AGENTS.md", "app");
      put("work/app/web/AGENTS.md", "web");
      put("work/app/.agents/skills/team/SKILL.md", "---\nname: team\n---");
      put("work/app/web/.claude/settings.local.json", "{ broken");

      const all = await get(at("work/app/web"));
      // Besides these there may be some of the computer the test runs on.
      const own = (a) => !a.program || a.program.startsWith(home);
      assert.deepEqual(all.agents.filter((a) => own(a) || a.setup).map((a) => a.name), ["Claude Code", "Codex"]);
      assert.equal(all.home, home);
      assert.equal(rel(all.project), "work/app");
      const claude = all.by[".claude"], codex = all.by.codex;
      assert.ok(own(codex));
      assert.match(codex.program, /bin\/codex/);
      assert.deepEqual(shown(claude), [".claude/CLAUDE.md", "work/app/AGENTS.md", "work/app/web/AGENTS.md", ".claude/rules/deep/style.md"]);
      assert.equal(claude.instructions.find((f) => f.path.endsWith(".claude/CLAUDE.md")).size, 2);
      assert.deepEqual(claude.skills.map((s) => [s.name, s.source]), [["from-good", "good plugin"], ["one", null], ["web", "claude.ai"]]);
      assert.deepEqual(claude.hooks.map((h) => [h.event, h.run, h.source]), [["Stop", "ding", null], ["PreToolUse", "good", "good plugin"]]);
      assert.equal(claude.problems.length, 1);
      assert.ok(!JSON.stringify(all).includes("secret"));
      assert.deepEqual(shown(codex), [".codex/AGENTS.md new", "work/app/AGENTS.md", "work/app/web/AGENTS.md"]);
      assert.deepEqual(codex.skills.map((s) => [s.name, s.scope]), [["team", "project"]]);
      assert.deepEqual(codex.hooks.map((h) => h.run), ["c"]);

      // Another program may be called pi too, so that alone is not enough.
      put("bin/pi", "#!/bin/sh\n");
      fs.chmodSync(at("bin/pi"), 0o755);
      assert.equal((await get(home)).by.pi, undefined);
      put(".pi/agent/auth.json", "secret");
      put(".pi/agent/SYSTEM.md", "s");
      put(".pi/agent/settings.json", JSON.stringify({ apiKey: "secret", packages: ["npm:@a/b", { source: "https://me:secret@x.org/c" }], extensions: ["~/mine.ts", "-builtin:mcp"] }));
      for (const f of ["one.ts", "readme.md", "two/index.ts", "two/lib/index.ts", "three/package.json", "three/index.js", "four/other.ts", "node_modules/index.js"]) put(`.pi/agent/extensions/${f}`);
      put(".pi/agent/skills/x/deep/SKILL.md", "---\nname: deep\n---");
      put("work/app/web/.pi/SYSTEM.md", "mine");
      put("work/app/web/.pi/extensions/near.js");
      const withPi = await get(at("work/app/web")), { pi } = withPi.by;
      assert.match(pi.program, /bin\/pi/);
      assert.ok(pi.extensions && !codex.extensions);
      assert.deepEqual(shown(pi), [".pi/agent/AGENTS.md new", "work/app/AGENTS.md", "work/app/web/AGENTS.md", "work/app/web/.pi/SYSTEM.md"]);
      assert.deepEqual(pi.skills.map((s) => s.name), ["team", "deep"]);
      assert.deepEqual(pi.hooks.map((h) => h.run).sort(), ["https://x.org/c", "near.js", "npm:@a/b", "one.ts", "three/", "two/", "~/mine.ts"]);
      assert.ok(!JSON.stringify(withPi).includes("secret"));

      // With a CLAUDE.md it does not read AGENTS.md. In the home folder there is no project.
      put("work/app/CLAUDE.md");
      assert.deepEqual(shown((await get(at("work/app"))).by[".claude"]).slice(0, 2), [".claude/CLAUDE.md", "work/app/CLAUDE.md"]);
      const athome = await get(home);
      assert.equal(athome.project, null);
      assert.deepEqual(shown(athome.by.codex), [".codex/AGENTS.md new"]);
      assert.equal((await get(at("gone"))).project, null);

      // Saving: what was there is kept, and what changed meanwhile is not overwritten.
      const path = `${home}/work/app/AGENTS.md`;
      const kept = await save(host, null, path, "app", "zażółć 'it' $HOME\n", true);
      assert.equal(fs.readFileSync(at("work/app/AGENTS.md"), "utf8"), "zażółć 'it' $HOME\n");
      assert.equal(fs.readFileSync(kept, "utf8"), "app");
      await assert.rejects(save(host, null, path, "app", "b", true), /changed meanwhile/);
      assert.equal(await save(host, null, `${home}/work/new/AGENTS.md`, undefined, "n", true), null);
      assert.equal(fs.readFileSync(at("work/new/AGENTS.md"), "utf8"), "n");
      assert.ok(!canSave(host, null, "ż".repeat(100000)));
      for (let i = 0; i < 55; i++) fs.writeFileSync(join(dirname(kept), `2020-${i}`), "");
      await save(host, null, `${home}/work/new/AGENTS.md`, "n", "m", true);
      assert.equal(fs.readdirSync(dirname(kept)).length, 50);
      assert.ok(fs.existsSync(kept));
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  });
