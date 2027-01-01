# AI agents

[← herdr-files](../README.md)

![The AI agents window](agents.png)

**Agents** in the tab bar shows the AI agents on the active terminal's machine: those installed there, those with settings there, and those
running in Herdr. The icons next to a name mean: running now (and how many), installed, and connected to the other agents (green) or not (orange).

Click an agent to see:

- **Instructions**: the files it reads when it starts, such as `CLAUDE.md` and `AGENTS.md`, for this project and for every project. Click one to edit it, or to create it if it is not there.
- **Skills**: what each is for. Click one to read it.
- **Hooks**: the commands the agent runs by itself, and when. Only the hooks are shown from its settings, not the rest. A password written in a hook's command would be visible.
- **Usage**: how much of the account's limits is used, and when they reset. The list shows the limit closest to its end: orange from 80%, red from 95%.
- **Running**: its terminals in Herdr.

Pi has **Extensions** in place of hooks: code that adds to it, and the packages named in its settings. What a package brings is not listed.

This works for Claude Code, Codex, OpenCode, Grok, Hermes, Pi, Gemini CLI and GitHub Copilot. Others, such as Cursor, Kiro, Amp, Kimi and Antigravity, are only listed.
Skills and hooks that come with Codex plugins are not shown.

## Usage of all agents

![The usage of three agents, with limits and Codex's tokens](usage.png)

**Usage** at the top of the window shows everything the agents tell about their usage, one below the other. Press it again to go back.

- **Limits**: how much is used and when they reset. The green circle fills up as the reset comes closer. It is left out where the length of the period is not known.
- **Claude Code**: also what the last 24 hours and 7 days went to, in its own words and from this machine only.
- **Codex**: also its tokens: today, 7 days, 30 days, in total, and a bar for each of the last 30 days. It needs a version of Codex that counts them. Days are in UTC.

If an agent does not answer, its last reading stays for up to 7 days, with the time it is from, and it is asked again after a minute, then less and less often.
An agent that never told anything is left out. If one is missing that you expected, its own **Usage** tab says why.

It works for Claude Code, Codex, Grok and Hermes. Each is asked with its own command, which uses none of your limit; herdr-files reads no keys.
With several Claude accounts (`~/.claude`, `~/.claude-two`), each is asked separately. It asks when you open the window (at most once a minute), when you press **Refresh**, and by itself every 10 minutes.

**Auto refresh** at the bottom of the window changes that: **Off**, 5, 10 or 30 minutes, or 1 hour. It works only while the window shows, and the time of the last reading is beside it.

When you save a file, the version before goes to `~/.local/state/herdr-files/backups` on that machine (`%LOCALAPPDATA%\herdr-files\backups` on Windows).
The last 50 are kept. If something else changed the file while you edited it, the window asks which version to keep.

## Talking to each other

Agents in Herdr can pass work to each other with `hc`, the command of herdr-core. **Talking to each other** shows whether Claude Code, Codex,
OpenCode, Grok, Hermes and Pi know that. The dot on the **Agents** button is green when all do, orange when something is missing.

**Connect** sets it up, on that machine only:

- It adds herdr-core's skill where it is missing.
- It adds a short text to the instructions Claude Code, Codex, OpenCode and Pi read in every project. The window shows it in full. Your own text there stays.
- It turns off Codex's `daemon_auto_start`. With it, all Codex terminals share one background server and Herdr takes them for a single terminal.

Then tell Claude "give this to Codex", in any language, and it sends it to the Codex of the same workspace, or starts one. Agents read their
instructions when they start, so this holds for those you start afterwards. The light shows how they are set up, not what an agent will do.

**Remove instructions** takes the text out again. Uninstalling herdr-files does not, so press it first.
To undo the Codex setting: `codex features enable daemon_auto_start`.
