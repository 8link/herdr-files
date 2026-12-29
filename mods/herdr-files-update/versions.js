// Whether there is a newer herdr-files, free of UI. The installer copies this file into its copy of the tab bar.

// Not GitHub's API: that answers 60 questions an hour for everyone behind one address.
const COMMITS = "https://github.com/8link/herdr-files/commits/main.atom";
/** In Herdr's shared state: what the last look found, as `newest` gives it, with `from` and `at`. */
export const FOUND = "herdr-files.newest";
// There too: when a window last said, every 2 seconds, that it is in the middle of something an update would cut short.
const BUSY = [["herdr-files.busy-transfer", "Files are being copied. Wait until that is done."], ["herdr-files.busy-agents", "A file in the AI agents window is not saved. Save it first."]];
/** Why not to update now, or null. */
export const holdUp = (shared, now = Date.now()) => BUSY.find(([key]) => now - (shared(key) || 0) < 6000)?.[1] ?? null;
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
export async function look(fetch, from, now = Date.now()) {
  const r = await fetch(COMMITS, { headers: { "User-Agent": "herdr-files" } });
  if (!r.ok) throw new Error(`GitHub answered with error ${r.status}`);
  return { ...newest(commits(await r.text()), from), from, at: now };
}

/** Whether to look by itself: every hour, as Herdr does for itself, and at once for another version.
 *  `fresh`: after a start, or when someone opens the window; then only not twice in a minute. */
export const isDue = (found, from, fresh, now = Date.now()) => Boolean(from) && (!found || found.from !== from || !(now - found.at < (fresh ? MINUTE : HOUR)));

/** What is waiting: names for people, of `updates()` from Herdr and of what was found. */
export function waiting(updates, found, from) {
  const { app, core } = updates, theirs = !updates.off_because;
  return [
    ...(theirs && app.updates && (app.ready || (app.available && !(updates.mode === "auto" && app.downloading))) ? [`Herdr ${app.ready ?? app.available}`] : []),
    // One a package manager owns is updated there.
    ...(theirs && core.ready && !core.managed ? [`herdr-core ${core.ready}`] : []),
    ...(found?.ahead > 0 && found.from === from ? ["herdr-files"] : []),
  ];
}

export const installed = async (readTextFile, home) => {
  const text = await readTextFile(`${home}/mods/file-transfer/version`).catch(() => null);
  return /^[0-9a-f]{40}$/.exec(text?.trim() ?? "")?.[0] ?? null;
};
