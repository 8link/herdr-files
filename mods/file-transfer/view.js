// What the viewer needs to know of a file, free of UI. `host` is as in transfer.js.

import { opensAsIs, readStart, readText } from "./transfer.js";

const MB = 1024 * 1024;
/** Only so much of a text is read, and shown. */
export const TEXT_LIMIT = MB;
// Herdr stops a mod that works for half a second without a break, and this is converted here.
export const UTF16_LIMIT = MB / 4;
/** Herdr shows no larger image files. */
export const IMAGE_LIMIT = 16 * MB;

const extension = (name) => /[^/]\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? "";
const IMAGES = new Set(["png", "jpg", "jpeg", "jfif", "gif", "bmp", "webp"]);
const MARKDOWN = new Set(["md", "markdown"]);
const TEXTS = new Set(["txt", "log", "json", "csv"]);
const LANGUAGES = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", yml: "yaml", jsonc: "json", bash: "sh", txt: "", log: "", csv: "" };

/** "image", "markdown", "text", or null if the viewer has nothing for this type.
 *  Of an unknown type it is "text" too: whether it really is shows in the file. */
export function viewKind(name) {
  const type = extension(name);
  if (IMAGES.has(type)) return "image";
  if (MARKDOWN.has(type)) return "markdown";
  return opensAsIs(name) && !TEXTS.has(type) ? null : "text";
}

/** The language to color a text as. */
export function language(name) {
  const type = extension(name);
  return LANGUAGES[type] ?? type;
}

/** The text of a file from its start as UTF-8, or null if it is not text. `cut`: there is more in the file. */
export function textOf(start, cut) {
  if (start.includes("\0")) return null;
  const text = start.replace(/^\ufeff/, "");
  // The end may be half a character.
  return cut ? text.slice(0, text.lastIndexOf("\n") + 1) || text.slice(0, -1) : text;
}

/** Its bytes as UTF-16, which Notepad and PowerShell's > also write. */
export function fromUtf16(bytes) {
  const parts = [];
  for (let i = 0; i + 1 < bytes.length; i += 8192) {
    const codes = [];
    for (let j = i; j < i + 8192 && j + 1 < bytes.length; j += 2) codes.push(bytes[j] | (bytes[j + 1] << 8));
    parts.push(String.fromCharCode(...codes));
  }
  return parts.join("");
}

/** { width, height } of an image as it is shown, from the file's first bytes.
 *  Null: not an image Herdr can show. "more": it takes more of the file to tell. */
export function imageSize(b) {
  const le16 = (i) => b[i] | (b[i + 1] << 8), be16 = (i) => (b[i] << 8) | b[i + 1];
  const le32 = (i) => le16(i) + le16(i + 2) * 65536, be32 = (i) => be16(i) * 65536 + be16(i + 2);
  const text = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  const size = (width, height) => (width > 0 && height > 0 ? { width, height } : null);
  if (b.length < 26) return null;
  if (be32(0) === 0x89504e47) return size(be32(16), be32(20));
  if (text(0, 4) === "GIF8") return size(le16(6), le16(8));
  // Upside down with a negative height. The oldest kind has short numbers.
  if (text(0, 2) === "BM") return le32(14) === 12 ? size(le16(18), le16(20)) : size(le32(18), Math.abs(le32(22) | 0));
  if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP" && b.length > 30) {
    const kind = text(12, 4);
    if (kind === "VP8 ") return size(le16(26) & 0x3fff, le16(28) & 0x3fff);
    if (kind === "VP8L") return size((le16(21) & 0x3fff) + 1, ((le32(21) >>> 14) & 0x3fff) + 1);
    if (kind === "VP8X") return size(le16(24) + b[26] * 65536 + 1, le16(27) + b[29] * 65536 + 1);
  }
  if (be16(0) !== 0xffd8) return null;
  let turned = false;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const mark = b[i + 1];
    if (mark === 0xff) { i++; continue; }
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
      return turned ? size(be16(i + 5), be16(i + 7)) : size(be16(i + 7), be16(i + 5));
    // A photo taken upright is often stored lying, with a note to turn it.
    if (mark === 0xe1 && text(i + 4, 4) === "Exif") {
      const at = i + 10, little = b[at] === 0x49, n16 = little ? le16 : be16, first = at + (little ? le32 : be32)(at + 4);
      for (let e = 0; first + 14 + e * 12 < b.length && e < n16(first); e++)
        if (n16(first + 2 + e * 12) === 0x112) turned = n16(first + 10 + e * 12) >= 5;
    }
    i += 2 + be16(i + 2);
  }
  return "more";
}

/** Reads what the viewer shows. Resolves with { kind, size, text?, cut?, image? }, sizes in bytes;
 *  `image` is its { width, height }. Rejects with a message for the user. */
export async function look(host, on, path, name) {
  const kind = viewKind(name);
  if (!kind) throw new Error("There is no viewer for this type of file.");
  if (kind === "image") {
    let start = await readStart(host, on, path, MB / 4), image = imageSize(start.bytes);
    if (image === "more" && start.size > start.bytes.length) image = imageSize((start = await readStart(host, on, path, 4 * MB)).bytes);
    if (!image?.width) throw new Error("This is not an image that can be shown here.");
    if (start.size > IMAGE_LIMIT) throw new Error("This image is too large to show here: Herdr shows up to 16 MB.");
    return { kind, size: start.size, image };
  }
  let { size, text: start } = await readText(host, on, path, TEXT_LIMIT), limit = TEXT_LIMIT;
  // The mark UTF-16 starts with is no UTF-8.
  if (start.startsWith("\ufffd\ufffd")) {
    const { bytes } = await readStart(host, on, path, UTF16_LIMIT);
    if (bytes[0] === 0xff && bytes[1] === 0xfe) [start, limit] = [fromUtf16(bytes), UTF16_LIMIT];
  }
  const cut = size > limit, text = textOf(start, cut);
  if (text === null) throw new Error("There is no viewer for this file: it is not text.");
  return { kind, size, text, cut: cut && limit };
}
