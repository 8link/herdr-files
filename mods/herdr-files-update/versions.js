// Whether there is a newer herdr-files, free of UI. The installer copies this file into its copy of the tab bar.

// Not GitHub's API: that answers 60 questions an hour for everyone behind one address.
const feedOf = ({ repo, ref }) => `https://github.com/${repo}/commits/${ref}.atom`;
/** Where herdr-files comes from, unless it was installed from a fork or another branch. */
export const HOME = { repo: "8link/herdr-files", ref: "main" };
/** In Herdr's shared state: what the last look found, as `newest` gives it, with `from` and `at`. */
export const FOUND = "herdr-files.newest";
// There too: when a window last said, every second, that it is in the middle of something an update would cut short.
const BUSY = [["herdr-files.busy-transfer", "Files are being copied. Wait until that is done."], ["herdr-files.busy-agents", "A file in the AI agents window is not saved. Save it first."]];
/** Why not to update now, or null. */
export const holdUp = (shared, now = Date.now()) => BUSY.find(([key]) => Math.abs(now - (shared(key) || 0)) < 4000)?.[1] ?? null;
/** There too: what `isStale` last said. */
export const STALE = "herdr-files.stale";
/** There too: when an installer was last known to run. While it does, no window starts what it would cut short. */
export const UPDATING = "herdr-files.updating";
export const updating = (shared, now = Date.now()) => Math.abs(now - (shared(UPDATING) || 0)) < 60000;
const HOUR = 3600000, MINUTE = 60000;

const plain = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|quot|apos|amp));/gi, (_m, d, x, name) => (name ? { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[name.toLowerCase()] : String.fromCodePoint(d ? Number(d) : parseInt(x, 16))));

/** The commits in GitHub's feed, the newest first: [{ sha, title }]. Its own titles are cut short, so they are read from the text. */
export function commits(feed) {
  return feed.split("<entry>").slice(1).map((entry) => {
    const html = plain(/<content[^>]*>([\s\S]*?)<\/content>/.exec(entry)?.[1] ?? "");
    return { sha: /Commit\/([0-9a-f]{40})</.exec(entry)?.[1], title: plain((/<pre[^>]*>([^\n]*)/.exec(html)?.[1] ?? "").replace(/<[^>]*>/g, "")).trim().slice(0, 200) };
  }).filter((c) => c.sha);
}

/** What the list of commits means for the installed one: { latest, ahead, more, changes }. `ahead`: how many are
 *  newer, null if the installed one is not known. `more`: at least so many. `changes`: their titles, the newest first. */
export function newest(commits, from) {
  if (!commits.length) throw new Error("GitHub gave no list of versions");
  const at = from ? commits.findIndex((c) => c.sha === from) : -1, ahead = !from ? null : at < 0 ? commits.length : at;
  return { latest: commits[0].sha, ahead, more: Boolean(from) && at < 0, changes: commits.slice(0, ahead ?? 0).map((c) => c.title) };
}

/** Asks GitHub. `fetch` as in a browser. */
export async function look(fetch, from, source = HOME, now = Date.now()) {
  const r = await fetch(feedOf(source), { headers: { "User-Agent": "herdr-files" } });
  if (!r.ok) throw new Error(`GitHub answered with error ${r.status}`);
  return { ...newest(commits(await r.text()), from), from, at: now };
}

/** Whether to look by itself: every hour, as Herdr does for itself, and at once for another version.
 *  `fresh`: after a start, or when someone opens the window; then only not twice in a minute. */
export const isDue = (found, from, fresh, now = Date.now()) => {
  // Below 0 when the clock was set back.
  const age = now - (found?.at ?? 0);
  return Boolean(from) && (!found || found.from !== from || !(age >= 0 && age < (fresh ? MINUTE : HOUR)));
};

/** What is waiting: names for people, of `updates()` from Herdr, of what was found, and of `isStale`. */
export function waiting(updates, found, from, stale = false) {
  const { app, core } = updates, theirs = !updates.off_because;
  return [
    ...(theirs && app.updates && (app.ready || (app.available && !(updates.mode === "auto" && app.downloading))) ? [`Herdr ${app.ready ?? app.available}`] : []),
    // One a package manager owns is updated there.
    ...(theirs && core.ready && !core.managed ? [`herdr-core ${core.ready}`] : []),
    ...(stale || (found?.ahead > 0 && found.from === from) ? ["herdr-files"] : []),
  ];
}

export const installed = async (readTextFile, home) => {
  const text = await readTextFile(`${home}/mods/file-transfer/version`).catch(() => null);
  return /^[0-9a-f]{40}$/.exec(text?.trim() ?? "")?.[0] ?? null;
};

/** The repository and branch it was installed from: { repo, ref }. */
export async function sourceOf(readTextFile, home) {
  const text = await readTextFile(`${home}/mods/file-transfer/source`).catch(() => "");
  const [, repo, ref] = /^([\w.-]+\/[\w.-]+) ([\w.\/-]+)\s*$/.exec(text ?? "") ?? [];
  return repo ? { repo, ref } : HOME;
}

/** Whether Herdr has another tab bar or sidebar than the ones the installer copied and added to. It notes in each
 *  copy how long the files were. */
export async function isStale(readTextFile, home) {
  for (const name of ["sheet-tabs", "sheet-side"]) {
    const note = await readTextFile(`${home}/mods/${name}-herdr-files/herdr-files.json`).then(JSON.parse).catch(() => null);
    for (const [file, length] of Object.entries(note?.source ?? {}))
      if ((await readTextFile(`${home}/mods/${name}/${file}`).catch(() => null))?.length !== length) return true;
  }
  return false;
}
