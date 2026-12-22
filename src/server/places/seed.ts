import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import placesFile from "@/data/places-bh.json";
import vilasFile from "@/data/vilas-favelas.json";
import { getDb } from "@/db";
import { areas, layers, places, properties } from "@/db/schema";
import { RMBH_BBOX } from "@/domain/geo";
import { gymBrand } from "@/domain/gyms";
import { PLACE_KINDS } from "@/domain/places";
import { normalizeText } from "@/domain/text";
import { logger } from "@/lib/logger";

/** Files shipped in src/data → tables, only when their content changed (hash kept in `layers`). */
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const placeSchema = z.object({
  kind: z.enum(PLACE_KINDS),
  name: z.string().trim().min(1).max(200),
  brand: optionalText(100),
  address: optionalText(300),
  neighborhood: optionalText(120),
  lat: z.number().min(RMBH_BBOX.south).max(RMBH_BBOX.north),
  lng: z.number().min(RMBH_BBOX.west).max(RMBH_BBOX.east),
  source: z.string().min(1).max(60).refine((s) => s !== "manual"),
  ref: z.string().min(1).max(200),
});

const vilaSchema = z.object({
  properties: z.object({ name: z.string().trim().min(1).max(200), source: optionalText(200), group: optionalText(200), class: optionalText(100) }),
  geometry: z.object({ type: z.enum(["Polygon", "MultiPolygon"]), coordinates: z.array(z.unknown()).min(1) }),
});
/** Public housing developments are in the city's file but are not a criterion of the owner. */
const isVila = (cls: string | null) => !/loteamento/i.test(cls ?? "");
/** Kinds in `areas`: the second one holds the outlines the owner chose to ignore. */
export const VILA = "vila_favela";
export const VILA_IGNORED = "vila_favela_ignorada";

/** Seed records whose position was derived from the address, about 50 m off. */
export const isEstimatedRef = (ref: string) => ref.startsWith("geo:");

const versionOf = (file: unknown) => `versão ${createHash("sha256").update(JSON.stringify(file)).digest("hex").slice(0, 16)}`;

async function isCurrent(key: string, version: string): Promise<boolean> {
  const [row] = await getDb().select({ v: layers.sourceDate }).from(layers).where(eq(layers.key, key));
  return row?.v === version;
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
async function markLoaded(tx: Tx, key: string, title: string, source: string, version: string, count: number): Promise<void> {
  const set = { title, source, sourceDate: version, featureCount: count, status: "ok", error: null, refreshedAt: new Date() };
  await tx.insert(layers).values({ key, category: "infraestrutura", ...set }).onConflictDoUpdate({ target: layers.key, set });
}

/** Valid entries of a file; one bad record never blocks the rest. */
function valid<S extends z.ZodType>(schema: S, items: unknown, what: string): z.output<S>[] {
  const list = Array.isArray(items) ? items : [];
  const out = list.flatMap((x) => {
    const r = schema.safeParse(x);
    return r.success ? [r.data] : [];
  });
  if (out.length < list.length) logger.warn({ what, skipped: list.length - out.length }, "seed records skipped");
  return out;
}

/**
 * Upserts the shipped places by `ref`. The owner's edits win: hidden rows stay hidden and manual
 * rows are never touched. Records that left the file are removed unless hidden.
 */
export async function seedPlaces(file: unknown = placesFile): Promise<{ changed: boolean; count: number }> {
  const version = versionOf(file);
  if (await isCurrent("locais", version)) return { changed: false, count: 0 };
  const items = [...new Map(valid(placeSchema, Array.isArray(file) ? file : (file as { items?: unknown }).items, "places").map((p) => [p.ref, p])).values()];
  // An empty or unreadable file never wipes what is loaded.
  if (!items.length) return { changed: false, count: 0 };
  for (const p of items) if (p.kind === "academia") p.brand = gymBrand(p);
  const now = new Date();
  await getDb().transaction(async (tx) => {
    for (let i = 0; i < items.length; i += 300) {
      const rows = items.slice(i, i + 300).map((p) => ({ ...p, geom: sql`ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)`, updatedAt: now }));
      await tx
        .insert(places)
        .values(rows as never)
        .onConflictDoUpdate({
          target: places.ref,
          set: { kind: sql`excluded.kind`, name: sql`excluded.name`, brand: sql`excluded.brand`, address: sql`excluded.address`, neighborhood: sql`excluded.neighborhood`, lat: sql`excluded.lat`, lng: sql`excluded.lng`, geom: sql`excluded.geom`, source: sql`excluded.source`, updatedAt: now },
          setWhere: sql`${places.source} <> 'manual'`,
        });
    }
    const refs = JSON.stringify(items.map((p) => p.ref));
    await tx.delete(places).where(and(ne(places.source, "manual"), eq(places.hidden, false), sql`${places.ref} not in (select jsonb_array_elements_text(${refs}::jsonb))`));
    await markLoaded(tx, "locais", "Academias, supermercados, drogarias e shoppings", "Sites oficiais e OpenStreetMap (ODbL)", version, items.length);
    await tx.update(properties).set({ placesAt: null }).where(isNotNull(properties.placesAt));
  });
  return { changed: true, count: items.length };
}

/**
 * Vila/favela outlines → `areas`, replaced as a whole when the file changes; the areas the owner
 * ignored stay ignored. For these kinds the column `regional` holds the aglomerado, if any.
 */
export async function seedVilas(file: unknown = vilasFile): Promise<{ changed: boolean; count: number }> {
  const version = versionOf(file);
  if (await isCurrent("vilas_favelas", version)) return { changed: false, count: 0 };
  const items = valid(vilaSchema, (file as { features?: unknown }).features, "vilas").filter((v) => isVila(v.properties.class));
  if (!items.length) return { changed: false, count: 0 };
  const sources = [...new Set(items.map((v) => v.properties.source).filter(Boolean))].join("; ").slice(0, 300) || "Contornos públicos";
  await getDb().transaction(async (tx) => {
    const ignored = new Set((await tx.select({ k: areas.nameKey }).from(areas).where(eq(areas.kind, VILA_IGNORED))).map((r) => r.k));
    await tx.delete(areas).where(inArray(areas.kind, [VILA, VILA_IGNORED]));
    const used = new Map<string, number>();
    for (const { properties: v, geometry } of items) {
      const base = normalizeText(v.name) || "sem nome";
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      const nameKey = n > 1 ? `${base} #${n}` : base;
      const geom = sql`ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}), 4326)), 3))`;
      // The prefix keeps the outlines out of the OSM reload, which clears areas with source "osm".
      await tx.insert(areas).values({ kind: ignored.has(nameKey) ? VILA_IGNORED : VILA, name: v.name, nameKey, regional: v.group, source: `vilas:${v.source ?? "contornos públicos"}`, geom } as never);
    }
    await markLoaded(tx, "vilas_favelas", "Vilas e favelas (contornos)", sources, version, items.length);
    await tx.update(properties).set({ placesAt: null }).where(isNotNull(properties.placesAt));
  });
  return { changed: true, count: items.length };
}
