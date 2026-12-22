import { z } from "zod";
import { cleanPhotos, extractListing, type ListingDraft } from "./extract-listing";
import { httpUrl } from "./listing";
import { condoFromText, iptuFromText, salePriceFromText, streetFromText } from "./listing-text";
import { parseArea, parseCount } from "./money";
import { pageSnapshotSchema, type PageSnapshot } from "./page-snapshot";
import { normalizeText, titleCase } from "./text";
import type { TrackStage } from "./tracking";

export const ZAP_ORIGIN = "https://www.zapimoveis.com.br";
/** Most listings of one sync; more than this is refused, not silently cut. */
export const MAX_FAVORITES = 400;
/** Listings per server call (each carries up to ~50 KB of page excerpts). */
export const SYNC_BATCH = 20;

const field = z.string().max(400).default("");
/** One card of the favourites page, as shown, plus the excerpt of its own page when it was read. */
export const zapItemSchema = z.object({
  id: z.string().regex(/^\d{4,20}$/),
  url: httpUrl.refine((u) => u.startsWith(`${ZAP_ORIGIN}/`), "Endereço fora do ZAP."),
  tag: field, price: field, area: field, bedrooms: field, bathrooms: field, parking: field, location: field, street: field,
  photo: z.string().max(2_000).default(""),
  page: pageSnapshotSchema.nullable().default(null),
});
export type ZapItem = z.infer<typeof zapItemSchema>;

export const zapFolderSchema = z.object({ id: z.string().regex(/^[\w-]{4,64}$/), name: z.string().trim().max(120).transform((n) => n || "Sem nome") });
export type ZapFolder = z.infer<typeof zapFolderSchema>;

/** Folder "Visitar" → wants to visit; any other folder → under analysis. */
export function stageForFolder(name: string): TrackStage {
  return /^(quero )?visitar( \d+)?$/.test(normalizeText(name)) ? "quero_visitar" : "analise";
}

/** What the owner chose for this folder wins over its name (the portal's page does not always show the name). */
export const folderStage = (state: SyncState, folder: ZapFolder): TrackStage => state.folders[folder.id]?.stage ?? stageForFolder(folder.name);

/** Card + page → draft. What the card shows wins (it is this listing for sure); the page fills in the rest. */
export function extractZapItem(item: ZapItem): ListingDraft {
  const areaM2 = parseArea((/\d[\d.,]*/.exec(item.area) ?? [""])[0]);
  const bedrooms = item.bedrooms ? parseCount(item.bedrooms) : null;
  const page = extractListing(item.page ?? emptyPage(item.url), { id: item.id, areaM2, bedrooms });
  const iptu = iptuFromText(item.price);
  const tag = normalizeText(item.tag);
  // "Buritis, Belo Horizonte" (sometimes with a line above or below).
  const place = item.location.split("\n").map((l) => l.trim()).find((l) => l.includes(",") && !streetFromText(l)) ?? item.location.trim();
  const [bairro, city] = place.split(",").map((s) => s.trim());
  const street = streetFromText(item.street);
  const number = page.number ?? street?.number ?? null;
  return {
    ...page,
    url: item.url,
    // Without its page the only text is the address of the listing, never a description.
    title: item.page ? page.title : null, description: item.page ? page.description : null,
    deal: /\b(alugar|aluguel)\b/.test(tag) ? "aluguel" : /\b(comprar|venda|compra)\b/.test(tag) ? "venda" : page.deal,
    salePriceCents: salePriceFromText(item.price.replace(/cond[\s\S]*$/i, "")) ?? page.salePriceCents,
    condoCents: condoFromText(item.price) ?? page.condoCents,
    iptuCents: iptu?.cents ?? page.iptuCents, iptuPeriod: iptu ? (iptu.period ?? (iptu.cents === page.iptuCents ? page.iptuPeriod : null)) : page.iptuPeriod,
    areaM2: areaM2 ?? page.areaM2, bedrooms: bedrooms ?? page.bedrooms,
    bathrooms: (item.bathrooms ? parseCount(item.bathrooms) : null) ?? page.bathrooms, parking: (item.parking ? parseCount(item.parking) : null) ?? page.parking,
    neighborhood: bairro ? titleCase(bairro).slice(0, 120) : page.neighborhood, city: city ? titleCase(city).slice(0, 120) : page.city,
    street: street?.street ?? page.street, number,
    photos: page.photos.length ? page.photos : cleanPhotos([item.photo]),
    approximate: page.lat != null && !/\d/.test(number ?? ""),
  };
}

function emptyPage(url: string): PageSnapshot {
  return { url, title: "", metas: {}, jsonLd: [], images: [], text: "", excerpts: [] };
}

/** State of the favourites folders, kept on the source row between syncs. */
const excludedSchema = z.object({ id: z.string(), title: z.string(), url: z.string(), reason: z.string() });
export const folderStateSchema = z.object({
  name: z.string(), /** Stage of its homes, chosen by the owner. */ stage: z.enum(["quero_visitar", "analise"]).optional(), at: z.string(), total: z.number(), created: z.number(), updated: z.number(), complete: z.boolean(), details: z.number(),
  /** Accepted listings seen in the folder: what the next sync compares with. */
  ids: z.array(z.string()), excluded: z.array(excludedSchema),
  /** Accepted before and no longer in any folder. */
  removed: z.array(z.object({ id: z.string(), at: z.string() })),
});
export type FolderState = z.infer<typeof folderStateSchema>;
export type Excluded = z.infer<typeof excludedSchema>;
export const syncStateSchema = z.object({ kind: z.literal("zap-sync"), folders: z.record(z.string(), folderStateSchema) });
export type SyncState = z.infer<typeof syncStateSchema>;

export function readSyncState(raw: unknown): SyncState {
  const res = syncStateSchema.safeParse(raw);
  return res.success ? res.data : { kind: "zap-sync", folders: {} };
}

export type FolderSync = { folder: ZapFolder; at: string; seen: string[]; accepted: string[]; excluded: Excluded[]; created: number; updated: number; details: number; complete: boolean };

/**
 * Next state after reading one folder. Only a complete reading can say that something left; a
 * partial one keeps the previous members. What moved to another folder did not leave.
 */
export function applySync(state: SyncState, s: FolderSync): SyncState {
  const prev = state.folders[s.folder.id];
  const seen = new Set(s.seen);
  const elsewhere = new Set(Object.entries(state.folders).filter(([id]) => id !== s.folder.id).flatMap(([, f]) => f.ids));
  const gone = (prev?.ids ?? []).filter((id) => !seen.has(id));
  const removed = (prev?.removed ?? []).filter((r) => !seen.has(r.id) && !elsewhere.has(r.id));
  if (s.complete) for (const id of gone) if (!elsewhere.has(id) && !removed.some((r) => r.id === id)) removed.push({ id, at: s.at });
  // Still in the folder but not importable now (price withheld, for instance): it stays a member.
  const ids = [...new Set([...s.accepted, ...(prev?.ids ?? []).filter((id) => seen.has(id)), ...(s.complete ? [] : gone)])];
  const folders = Object.fromEntries(Object.entries(state.folders).map(([id, f]) => [id, { ...f, removed: f.removed.filter((r) => !seen.has(r.id)) }]));
  folders[s.folder.id] = { name: s.folder.name, ...(prev?.stage && { stage: prev.stage }), at: s.at, total: s.seen.length, created: s.created, updated: s.updated, details: s.details, complete: s.complete, ids, excluded: s.excluded, removed: removed.slice(-100) };
  return { kind: "zap-sync", folders };
}
