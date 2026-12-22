import { z } from "zod";
import { httpUrl } from "./listing";

/**
 * Bounded picture of a listing page, taken by the bookmarklet (from the DOM) or by the server
 * (from the HTML of a pasted link). Both feed the same extractor. Never the whole page.
 */
export const LIMITS = { text: 20_000, jsonLd: 20_000, jsonLdCount: 20, images: 40, excerpts: 40, excerpt: 12_000, excerptTotal: 45_000 } as const;

export const pageSnapshotSchema = z.object({
  url: httpUrl,
  title: z.string().max(500).default(""),
  metas: z.record(z.string().max(100), z.string().max(3_000)).default({}),
  jsonLd: z.array(z.string().max(LIMITS.jsonLd)).max(LIMITS.jsonLdCount).default([]),
  images: z.array(z.string().max(2_000)).max(LIMITS.images).default([]),
  text: z.string().max(LIMITS.text).default(""),
  /** Pieces of embedded JSON, unescaped, with their position in the page. */
  excerpts: z.array(z.object({ pos: z.int().min(0), text: z.string().max(LIMITS.excerpt) })).max(LIMITS.excerpts).default([]),
});
export type PageSnapshot = z.infer<typeof pageSnapshotSchema>;

/** Keys worth keeping from embedded JSON: [key, characters after it, occurrences]. */
export const EXCERPT_KEYS: ReadonlyArray<readonly [string, number, number]> = [
  ['"amenities":{', 2_500, 3], ['"coordinates":{', 250, 4], ['"latitude":', 150, 4], ['"lat":', 100, 4], ['"streetNumber":', 120, 3],
  ['"street":', 200, 3], ['"publicationType":', 120, 2], ['"businessType":', 120, 3], ['"unitTypes":', 120, 2], ['"medias":[', 9_000, 2],
];

/** Windows around the interesting keys, merged when they overlap (same algorithm in the bookmarklet). */
export function jsonExcerpts(html: string): PageSnapshot["excerpts"] {
  const s = html.replace(/\\+"/g, '"').replace(/\\+u002[fF]|\\+\//g, "/").replace(/\\+u0026/g, "&");
  const spans: Array<[number, number]> = [];
  for (const [key, size, times] of EXCERPT_KEYS) {
    let from = 0;
    for (let n = 0; n < times; n++) {
      const i = s.indexOf(key, from);
      if (i < 0) break;
      spans.push([Math.max(0, i - 60), i + key.length + size]);
      from = i + key.length;
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [a, b] of spans) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] && Math.max(b, last[1]) - last[0] <= LIMITS.excerpt) last[1] = Math.max(last[1], b);
    else merged.push([last && a <= last[1] ? last[1] : a, Math.max(b, last?.[1] ?? 0)]);
  }
  const out: PageSnapshot["excerpts"] = [];
  let total = 0;
  for (const [a, b] of merged) {
    const text = s.slice(a, Math.min(b, a + LIMITS.excerpt));
    if (!text || total + text.length > LIMITS.excerptTotal || out.length >= LIMITS.excerpts) continue;
    total += text.length;
    out.push({ pos: a, text });
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", sup2: "²", ordm: "º", ordf: "ª", ndash: "–", bull: "•" };
const ACCENT: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", cedil: "\u0327", uml: "\u0308" };
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h: string) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d{1,7});/g, (_, d: string) => codePoint(Number(d)))
    .replace(/&([a-z])(acute|grave|circ|tilde|cedil|uml);/gi, (_, l: string, a: string) => (l + ACCENT[a.toLowerCase()]).normalize("NFC"))
    .replace(/&([a-z0-9]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole);
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? "");
  return out;
}

/** HTML of a page → snapshot (no DOM: regular expressions over a size-capped document). */
export function htmlToSnapshot(html: string, url: string): PageSnapshot {
  const metas: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]{1,4000}>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase();
    if (/^(og:|product:|twitter:|description$|geo\.|icbm$|place:)/.test(key) && a.content && Object.keys(metas).length < 60) metas[key.slice(0, 100)] ??= a.content.slice(0, 3_000);
  }
  const jsonLd = [...html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).filter((s) => s && s.length <= LIMITS.jsonLd).slice(0, LIMITS.jsonLdCount);
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const images: string[] = [];
  for (const m of body.matchAll(/<img\b[^>]{1,4000}>/gi)) {
    const a = attrs(m[0]);
    const src = a["data-src"] ?? a["data-lazy-src"] ?? a.src;
    if (!src || src.startsWith("data:") || (a.width && Number(a.width) < 200)) continue;
    try {
      const abs = new URL(src, url).toString();
      if (abs.length <= 2_000 && images.length < LIMITS.images && !images.includes(abs)) images.push(abs);
    } catch {
      // Unreadable image address: ignored.
    }
  }
  const text = decodeEntities(body.replace(/<\/?(p|div|li|ul|br|h\d|tr|td|th|dt|dd|section|header|footer|article|span)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " "))
    .replace(/[ \t\r\u00a0]+/g, " ").replace(/ ?\n[ \n]*/g, "\n").trim().slice(0, LIMITS.text);
  return {
    url, metas, jsonLd, images, text, excerpts: jsonExcerpts(html),
    title: decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 500),
  };
}

const CHALLENGE = /just a moment|attention required|access denied|acesso negado|are you (a )?human|robot or human|verifi(que|cando) (que|se) voc[êe]|n[ãa]o sou um rob[ôo]|pardon our interruption|captcha/i;

/** Why the site did not really show the listing to the server (plain Portuguese), or null when it did. */
export function refusalReason(status: number, snap: PageSnapshot): string | null {
  if (status === 404 || status === 410) return "Este anúncio não existe mais no site.";
  if ([401, 403, 407, 429, 451, 503].includes(status)) return `O site recusou a leitura automática (HTTP ${status}).`;
  if (status !== 200) return `O site respondeu com erro (HTTP ${status}).`;
  if (CHALLENGE.test(snap.title) || (snap.text.length < 1_500 && !snap.jsonLd.length && CHALLENGE.test(snap.text))) return "O site pediu uma verificação humana e não mostrou o anúncio.";
  if (snap.text.length < 200 && !snap.jsonLd.length && !snap.excerpts.length && !snap.metas["og:title"]) return "O site só mostra o anúncio dentro do navegador e devolveu uma página vazia.";
  return null;
}

const TRACKING = /^(utm_|gclid|fbclid|msclkid|gbraid|wbraid|mc_|_gl|_ga|srsltid|source$|ref$)/i;
/** Same listing, same address: no hash, no tracking parameters, no trailing slash. */
export function canonicalUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  u.protocol = "https:";
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return u.toString().replace(/\/(?=\?|$)/, "");
}
