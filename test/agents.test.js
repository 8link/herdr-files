import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { join, dirname } from "node:path";
import { execFile } from "node:child_process";
import { agentsOf, connect, disconnect, isReady, withRule, withoutRule, hasRule, RULE, SKILL } from "../mods/herdr-files-agents/agents.js";

const run = (cmd, args, env) => new Promise((resolve, reject) => execFile(cmd, args, { env }, (e, stdout, stderr) => (e && typeof e.code !== "number" ? reject(e) : resolve({ code: e?.code ?? 0, stdout, stderr }))));
const pwsh = await run("pwsh", ["-v"], process.env).then(() => true, () => false);

test("puts the instructions in, updates and removes them, and leaves the rest alone", () => {
  for (const own of ["", "# Mine\n\nBe brief.\n"]) {
    const text = withRule(own);
    assert.ok(hasRule(text) && text.startsWith(own.trimEnd()));
    assert.equal(withRule(text), text);
    assert.equal(withoutRule(text), own);
    const old = text.replace(RULE, "older words");
    assert.ok(!hasRule(old));
    assert.equal(withRule(old), text);
  }
  assert.equal(withoutRule("# Mine\r\n"), "# Mine\r\n");
  assert.ok(hasRule(withRule("a").replaceAll("\n", "\r\n")));
  assert.match(SKILL, /^---\nname: herdr-core\n/);
});

for (const windows of [false, true])
  test(`finds and connects agents${windows ? " (PowerShell)" : ""}`, { skip: process.platform === "win32" ? "needs a home folder of its own" : windows && !pwsh }, async () => {
    const home = fs.mkdtempSync(join(os.tmpdir(), "hf-agents-")), at = (p) => join(home, p);
    const put = (p, text) => { fs.mkdirSync(dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), text); };
    // Stands in for Codex's own command.
    put("bin/codex", `#!/bin/sh\necho "$@" >> "$HOME/asked"\nprintf '[features]\\ndaemon_auto_start = false\\n' >> "$HOME/.codex/config.toml"\n`);
    fs.chmodSync(at("bin/codex"), 0o755);
    const env = { ...process.env, HOME: home, PATH: `${at("bin")}:${process.env.PATH}` };
    const host = { windows, exec: (cmd, args) => run(cmd === "powershell" ? "pwsh" : cmd, args, env) };
    try {
      assert.deepEqual([...await agentsOf(host, null)], []);
      put(".claude/settings.json", "{}");
      put("dotfiles/claude.md", "Mówię po polsku, it's $HOME `x`.\n\n\n");
      fs.symlinkSync(at("dotfiles/claude.md"), at(".claude/CLAUDE.md"));
      put(".claude-two/settings.json", "{}");
      put(".claude-backup/x", "");
      put(".codex/config.toml", "model = \"x\"\n");
      put(".codex/app-server-daemon/daemon.pid", "");
      put(".config/opencode/opencode.json", "{}");
      put(".grok/config.toml", "");
      put(".pi/agent/CLAUDE.md", "Pi reads this\n");
      const before = await agentsOf(host, null);
      assert.deepEqual(before.map((a) => a.name), ["Claude Code", "Claude Code (~/.claude-two)", "Codex", "OpenCode", "Grok", "Pi"]);
      assert.equal(before[5].ruleFile, ".pi/agent/CLAUDE.md");
      assert.ok(!before.some(isReady));
      assert.equal(before[2].server, "on");
      // OpenCode reads Claude's file as long as it has none.
      assert.equal(before[3].ruleFile, ".claude/CLAUDE.md");

      await connect(host, null);
      const after = await agentsOf(host, null);
      assert.ok(after.every((a) => a.skill && a.rule !== false && a.server !== "on"), JSON.stringify(after));
      assert.equal(fs.readFileSync(at("asked"), "utf8").trim(), "features disable daemon_auto_start");
      assert.ok(fs.lstatSync(at(".claude/CLAUDE.md")).isSymbolicLink());
      assert.ok(fs.readFileSync(at(".claude/CLAUDE.md"), "utf8").startsWith("Mówię po polsku, it's $HOME `x`.\n"));
      assert.ok(!fs.existsSync(at(".config/opencode/AGENTS.md")));
      assert.equal(fs.readFileSync(at(".agents/skills/herdr-core/SKILL.md"), "utf8"), SKILL);
      const text = fs.readFileSync(at(".claude/CLAUDE.md"), "utf8");
      assert.ok(fs.readFileSync(at(".pi/agent/CLAUDE.md"), "utf8").startsWith("Pi reads this\n") && !fs.existsSync(at(".pi/agent/AGENTS.md")));
      await connect(host, null);
      assert.equal(fs.readFileSync(at(".claude/CLAUDE.md"), "utf8"), text);

      await disconnect(host, null);
      assert.equal(fs.readFileSync(at(".claude/CLAUDE.md"), "utf8"), "Mówię po polsku, it's $HOME `x`.\n");
      assert.ok((await agentsOf(host, null)).every((a) => !a.rule));
      assert.deepEqual(fs.readdirSync(at(".claude")).filter((n) => n.includes("herdr-files")), []);
    } finally { fs.rmSync(home, { recursive: true }); }
  });
