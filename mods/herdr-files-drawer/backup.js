// Export and import: Local notes and prompts in a file, to keep or to take to another computer. Free of UI.
//
// The file is { herdrFiles: "drawer", version: 1, exported, notes: [...], prompts: [...] }, with items as in drawer.js. A note also
// has the `machine` of its space. What is in Deleted is left out.

import { KINDS, newId, isBlank, titleOf } from "./drawer.js";

/** Herdr reads and writes files up to 1 MiB. */
const MOST = 1040000;
const bytes = (text) => text.replace(/[^\0-\x7f]/g, "xxx").length;
const number = (x) => (Number.isFinite(x) ? x : undefined);

/** The files to write: [{ name, text }]. One, or one of each kind when they are too long for that. `items`: { notes, prompts },
 *  `spaces`: [{ id, name, machine }]. */
export function pack(items, spaces, day) {
  const kept = {
    notes: items.notes.filter((x) => !x.deleted).map((x) => { const s = spaces.find((s) => s.id === x.space); return s ? { ...x, where: s.name, machine: s.machine ?? null } : x; }),
    prompts: items.prompts.filter((x) => !x.deleted),
  };
  const print = (what, space) => `${JSON.stringify({ herdrFiles: "drawer", version: 1, exported: day, ...what }, null, space)}\n`;
  const all = print(kept, 1);
  if (bytes(all) <= MOST) return [{ name: `herdr-drawer-${day}`, text: all }];
  return KINDS.map((kind) => ({ name: `herdr-drawer-${day}-${kind}`, text: print({ [kind]: kept[kind] }, 0) }));
}

/** What is in such a file: { notes, prompts }. */
export function unpack(text) {
  let data = null;
  try { data = JSON.parse(text.replace(/^\ufeff/, "")); } catch { /* told below */ }
  if (data?.herdrFiles !== "drawer") throw new Error("this is not a file that the Drawer exported");
  if (data.version !== 1) throw new Error("it was made by a newer herdr-files. Update first");
  const string = (x) => (typeof x === "string" ? x : "");
  const read = (kind) => (Array.isArray(data[kind]) ? data[kind] : []).filter((x) => x && typeof x === "object").map((x) => ({
    id: string(x.id), name: string(x.name), text: string(x.text).replaceAll("\r\n", "\n"), created: number(x.created), changed: number(x.changed),
    ...(number(x.used) ? { used: x.used } : {}), ...(x.pinned === true ? { pinned: true } : {}),
    ...(kind === "notes" ? { space: string(x.space), where: string(x.where), machine: string(x.machine) || null } : {}),
  })).filter((x) => !isBlank(x));
  return { notes: read("notes"), prompts: read("prompts") };
}

// Whose note it is here. A space has the same id on every computer, but for the machine's name before it. Else its name counts.
function home(note, spaces) {
  const bare = (id) => id.slice(id.indexOf("/") + 1), same = spaces.filter((s) => s.name === note.where), near = same.filter((s) => (s.machine ?? null) === note.machine);
  return spaces.find((s) => s.id === note.space) ?? spaces.find((s) => bare(s.id) === bare(note.space)) ?? (near.length === 1 ? near[0] : same.length === 1 ? same[0] : null);
}

/** Adds what is not among `items` yet, and changes nothing that is. Returns how many: { added, both, same, away }, `both` of them
 *  because the one here is different, `away` of them notes whose space is not open. */
export function merge(items, incoming, spaces) {
  const count = { added: 0, both: 0, same: 0, away: 0 }, now = Date.now();
  for (const { machine, ...x } of incoming) {
    const at = x.space === undefined ? null : home({ ...x, machine }, spaces), title = titleOf(x);
    if (at) Object.assign(x, { space: at.id, where: at.name });
    const old = items.find((y) => y.id === x.id && !y.deleted);
    const twin = (y) => !y.deleted && y.text === x.text && [title, `${title} (imported)`].includes(titleOf(y)) && (y === old || y.space === x.space);
    if (items.some(twin)) { count.same++; continue; }
    if (old) { x.name = `${title} (imported)`; count.both++; }
    if (!x.id || items.some((y) => y.id === x.id)) x.id = newId();
    items.push({ ...x, created: x.created ?? now, changed: x.changed ?? now });
    count.added++;
    if (x.space !== undefined && !at) count.away++;
  }
  return count;
}

export const amount = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
/** What an import does, or did, in sentences. `counts`: { notes, prompts } as merge() gives them. */
export function told(counts, done) {
  const { notes, prompts } = counts, sum = (key) => notes[key] + prompts[key], added = [["note", notes.added], ["prompt", prompts.added]].filter(([, n]) => n).map(([what, n]) => amount(n, what)).join(" and ");
  return [
    !added ? "Nothing new in this file." : done ? `Added ${added}.` : `${added} will be added.`,
    ...(sum("both") ? [`${sum("both")} of them ${sum("both") === 1 ? "differs" : "differ"} from what you have. Both stay, the added one as “(imported)”.`] : []),
    ...(sum("same") ? [`${sum("same")} ${sum("same") === 1 ? "is" : "are"} here already.`] : []),
    ...(notes.away ? [notes.away === 1 ? "The space of 1 note is not open. Find it in the list of spaces, under “Not open now”." : `The spaces of ${notes.away} notes are not open. Find them in the list of spaces, under “Not open now”.`] : []),
  ];
}

const slashes = (folder) => (/^[a-z]:|\\/i.test(folder) ? "\\" : "/");
export const joined = (folder, name) => `${folder.replace(/[\\/]+$/, "")}${slashes(folder)}${name}`;
/** A path as somebody types or pastes it: with ~, or in quotes. */
export function typedPath(path, home) {
  const plain = path.trim().replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
  return plain === "~" ? home : /^~[\\/]/.test(plain) ? joined(home, plain.slice(2)) : plain;
}

// Herdr gives null for what is not there, and an error for a folder or a file it can't read.
const there = (disk, path) => disk.read(path).then((text) => text !== null, () => true);

/** Writes the files into a folder, never over another one. Resolves with their paths. */
export async function store(disk, folder, files) {
  if (!/^([\\/]|[a-z]:[\\/])/i.test(folder)) throw new Error("give the whole path of a folder");
  // Herdr would make it, also when it is only a typing mistake.
  if (!(await there(disk, folder))) throw new Error(`there is no folder ${folder}`);
  const paths = [];
  for (const { name, text } of files) {
    for (let i = 1; ; i++) {
      const path = joined(folder, `${name}${i === 1 ? "" : ` (${i})`}.json`);
      if (await there(disk, path)) continue;
      await disk.write(path, text, null);
      paths.push(path);
      break;
    }
  }
  return paths;
}
