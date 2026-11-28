// Turns what someone submitted into something Claude can read: page text, a PDF, an image or a note.
import type { Block, Evidence } from "./ai.ts";

export type Submission = {
  link?: string;
  note?: string;
  file?: { name: string; type: string; data: string }; // base64
};

const MAX_CHARS = 60_000;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Public links only: refuse anything that points inside a network. */
function safeUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error("That link isn’t a valid URL.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https links can be checked.");
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) || h.includes(":")) {
    throw new Error("That link points somewhere private.");
  }
  return u;
}

/** Google Docs, Sheets and Slides have plain-text exports when shared with "anyone with the link". */
function exportUrl(u: URL): string {
  const m = /\/(document|spreadsheets|presentation)\/d\/([\w-]+)/.exec(u.pathname);
  if (u.hostname === "docs.google.com" && m) {
    const fmt = m[1] === "spreadsheets" ? "csv" : "txt";
    return `https://docs.google.com/${m[1]}/d/${m[2]}/export?format=${fmt}`;
  }
  return u.toString();
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|p|div|li|h[1-6]|tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

async function readLink(raw: string): Promise<Block[]> {
  const u = safeUrl(raw);
  const target = exportUrl(u);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch(target, { redirect: "follow", signal: ctl.signal, headers: { "user-agent": "MeltDawn-Referee/0.1" } });
  } catch {
    throw new Error("The referee couldn’t open that link. Is it public?");
  } finally {
    clearTimeout(timer);
  }
  const type = (res.headers.get("content-type") ?? "").toLowerCase();
  if (!res.ok) {
    return [{ type: "text", text: `[The link returned HTTP ${res.status}. It is probably private or broken.]` }];
  }
  if (type.includes("application/pdf")) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 20_000_000) throw new Error("That PDF is too big to check (20 MB max).");
    return [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } }];
  }
  if (IMAGE_TYPES.some((t) => type.includes(t))) {
    const buf = Buffer.from(await res.arrayBuffer());
    return [{ type: "image", source: { type: "base64", media_type: IMAGE_TYPES.find((t) => type.includes(t))!, data: buf.toString("base64") } }];
  }
  const body = await res.text();
  let text = type.includes("html") ? htmlToText(body) : body;
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS) + "\n[…cut for length]";
  const words = text.split(/\s+/).filter(Boolean).length;
  return [{ type: "text", text: `Content of ${u.toString()} (about ${words} words):\n\n${text || "[The page was empty.]"}` }];
}

function readFile(f: NonNullable<Submission["file"]>): Block[] {
  const type = (f.type || "").toLowerCase();
  const size = Math.floor((f.data.length * 3) / 4);
  if (size > 10_000_000) throw new Error("That file is too big (10 MB max).");
  if (type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) {
    return [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } }];
  }
  if (IMAGE_TYPES.includes(type)) return [{ type: "image", source: { type: "base64", media_type: type, data: f.data } }];
  if (type.startsWith("text/") || /\.(txt|md|csv|json)$/i.test(f.name)) {
    let text = Buffer.from(f.data, "base64").toString("utf8");
    if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS) + "\n[…cut for length]";
    const words = text.split(/\s+/).filter(Boolean).length;
    return [{ type: "text", text: `Uploaded file ${f.name} (about ${words} words):\n\n${text}` }];
  }
  throw new Error("The referee reads PDFs, images (PNG, JPG, GIF, WebP) and text files. Export Word files as PDF.");
}

export async function gather(s: Submission): Promise<Evidence> {
  const blocks: Block[] = [];
  const parts: string[] = [];
  if (s.link?.trim()) {
    blocks.push(...(await readLink(s.link)));
    parts.push(`a link (${s.link.trim().slice(0, 200)})`);
  }
  if (s.file?.data) {
    blocks.push(...readFile(s.file));
    parts.push(`a file (${s.file.name.slice(0, 80)})`);
  }
  if (s.note?.trim()) {
    blocks.push({ type: "text", text: `Their note:\n${s.note.trim().slice(0, 4000)}` });
    parts.push("a note");
  }
  if (!blocks.length) throw new Error("Send a link, a file or a note.");
  return { blocks, summary: parts.join(", ") };
}
