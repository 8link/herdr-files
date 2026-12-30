// The notes and prompts of the Drawer, and where they are kept. Free of UI: `disk` is { read(path), write(path, text, expected) }.
//
// Each kind is one JSON file on the user's computer: { version: 1, items: [...] }. An item is
// { id, name, text, created, changed, used?, pinned?, deleted?, space?, where? }: `space` is the id of a note's space, `where` its name.

export const KINDS = ["notes", "prompts"];
/** Herdr reads files up to 1 MiB. */
const MOST = 1000000;
const KEEP_DELETED = 50;

export const fileOf = (home, kind) => `${home.replace(/[\\/]+$/, "")}/data/herdr-files-drawer/${kind}.json`;
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
export const isBlank = (item) => !item.name.trim() && !item.text.trim();

const plain = (line) => line.replace(/^\s*(#+|[-*>])\s+/, "").trim();
/** What an item is called: its name, or else its first line. */
export function titleOf(item) {
  const line = item.name.trim() || plain(item.text.split("\n").find((l) => l.trim()) ?? "");
  return line.slice(0, 120) || "Untitled";
}
/** The first line that is not the title. */
export function aboutOf(item) {
  const lines = item.text.split("\n").map((l) => l.trim()).filter(Boolean);
  return (lines[lines.length && plain(lines[0]).slice(0, 120) === titleOf(item) ? 1 : 0] ?? "").slice(0, 160);
}

function parse(text) {
  if (text === null || !text.trim()) return [];
  let data = null;
  try { data = JSON.parse(text); } catch { /* told below */ }
  // Never written over: it may be all somebody's notes.
  if (!Array.isArray(data?.items)) throw new Error("its file is damaged");
  if (data.version !== 1) throw new Error("it was saved by a newer herdr-files. Update first");
  return data.items.filter((x) => x && typeof x.id === "string").map((x) => ({ ...x, name: String(x.name ?? ""), text: String(x.text ?? "") }));
}

function print(items) {
  const old = items.filter((x) => x.deleted).sort((a, b) => b.deleted - a.deleted);
  const drop = new Set(old.splice(KEEP_DELETED));
  for (;;) {
    const text = `${JSON.stringify({ version: 1, items: items.filter((x) => !drop.has(x)) }, null, 1)}\n`;
    // Its bytes, or a few more: Herdr has no TextEncoder.
    if (text.replace(/[^\0-\x7f]/g, "xxx").length <= MOST) return text;
    if (!old.length) throw new Error("there is no more room: 1 MB for all of them. Shorten or delete some");
    drop.add(old.pop());
  }
}

export async function load(disk, path) {
  return parse(await disk.read(path));
}

/** Changes the items on disk: `change(items)` edits the array it gets, and may run again if another window was faster.
 *  Resolves with { items, result }. */
export async function update(disk, path, change) {
  for (let left = 5; ; left--) {
    const was = await disk.read(path), items = parse(was), result = change(items), text = print(items);
    if (text === was) return { items, result };
    try {
      await disk.write(path, text, was);
      return { items: parse(text), result };
    } catch (e) {
      if (!left || (await disk.read(path)) === was) throw e;
    }
  }
}

/** Puts an edited item in. `base` is { name, text } as the editor got it, null for a new one. If it was changed elsewhere meanwhile, both
 *  stay: the edited one as a copy. Returns the item as it is now. */
export function put(items, item, base) {
  const at = items.findIndex((x) => x.id === item.id), now = Date.now();
  if (at < 0) { items.push({ ...item, created: item.created ?? now, changed: now }); return items.at(-1); }
  const old = items[at], same = (a, b) => a.name === b.name && a.text === b.text;
  if (base && !same(old, base) && !same(old, item)) {
    const { pinned, deleted, ...rest } = old;
    const copy = { ...rest, id: newId(), name: `${titleOf(item)} (my copy)`, text: item.text, created: now, changed: now };
    items.push(copy);
    return copy;
  }
  const { deleted, ...rest } = old;
  if (!same(old, item) || deleted) items[at] = { ...rest, name: item.name, text: item.text, changed: now };
  return items[at];
}

export function edit(items, id, fields) {
  const at = items.findIndex((x) => x.id === id);
  if (at < 0) return null;
  items[at] = { ...items[at], ...fields };
  for (const key of Object.keys(fields)) if (fields[key] === null) delete items[at][key];
  return items[at];
}

export function twice(items, id) {
  const old = items.find((x) => x.id === id);
  if (!old) return null;
  const { pinned, used, deleted, ...rest } = old, now = Date.now();
  items.push({ ...rest, id: newId(), name: `${titleOf(old)} (copy)`, created: now, changed: now });
  return items.at(-1);
}

/** Those to list: with all words of `query`, pinned first, then the last changed or used. `space`: only its notes; null for all. */
export function listed(items, { query = "", space = null, deleted = false } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), age = (x) => (deleted ? x.deleted : Math.max(x.changed ?? 0, x.used ?? 0));
  return items.filter((x) => Boolean(x.deleted) === deleted && (space === null || x.space === space))
    .filter((x) => { const all = `${x.name}\n${x.text}`.toLowerCase(); return words.every((w) => all.includes(w)); })
    .sort((a, b) => (deleted ? 0 : Boolean(b.pinned) - Boolean(a.pinned)) || age(b) - age(a));
}

const FIELD = /\{\{[ \t]*([^{}\n]{1,40}?)[ \t]*\}\}/g;
/** The names of the fields to fill in, such as {{file}}, each once. */
export const fieldsOf = (text) => [...new Set([...text.matchAll(FIELD)].map((m) => m[1]))];
/** The text with its fields filled in, in one pass: a value is never looked into. One without a value stays as it is. */
export const filled = (text, values) => text.replace(FIELD, (all, name) => (Object.hasOwn(values, name) && values[name] !== "" ? values[name] : all));

/** What may be typed into a terminal: without control characters, which are keys there, and without empty lines at the end. */
export const typed = (text) => text.replace(/\r\n?/g, "\n").replace(/[\0-\x08\x0b-\x1f\x7f-\x9f]/g, "").replace(/\s+$/, "");

/** Sends a text to an agent, with Enter. herdr-core waits while somebody's own text is unfinished there. */
export async function send(exec, address, text) {
  const r = await exec("hc", ["send", "--json", "--", address, text], { timeout: 120000 });
  if (r.code === 0) return;
  let error = null;
  for (const out of [r.stderr, r.stdout]) for (const line of out.split("\n")) try { error ??= JSON.parse(line).error ?? null; } catch { /* not that line */ }
  throw new Error(error?.message || r.stderr.trim() || `hc send failed (exit ${r.code})`);
}
