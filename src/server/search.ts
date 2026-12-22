import "server-only";
import { and, arrayContains, arrayOverlaps, asc, desc, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import { PRESET, type Filter } from "@/domain/filters";
import { PROPERTY_TYPES } from "@/domain/listing";
import { parseBbox } from "@/domain/geo";
import { WALK_LIMIT_M } from "@/domain/places";
import { bairroKey, REGION_BAIRROS } from "@/domain/region";
import { escapeLike, normalizeText } from "@/domain/text";

const p = properties;
const reais = (v: number) => v * 100;
const RISK_ORDER = ["baixo", "moderado", "atencao", "alto"];
const LABELS = ["excelente", "boa", "regular"];
const GRADE_MIN = { A: 80, B: 65, C: 50 } as const;

/** For sale and of an allowed type: the only properties shown, compared or notified (old favourites keep their page). */
export const onSale = sql`(${p.forSale} and (${p.type} is null or ${p.type} in (${sql.join(PROPERTY_TYPES.map((t) => sql`${t}`), sql`, `)})))`;

const REGION_NAMES = REGION_BAIRROS.filter((b) => b.defaultSelected).flatMap((b) => [b.name, ...b.aliases, ...(b.zapName ? [b.zapName] : [])]);
const REGION_KEYS = [...new Set(REGION_NAMES.flatMap((n) => [normalizeText(n), bairroKey(n)]))];
/** The "locais" stage stores in_region; before it runs, the bairro name decides (null when the bairro is unknown). */
export const inRegion = sql`coalesce(${p.inRegion}, ${p.neighborhoodKey} in (${sql.join(REGION_KEYS.map((k) => sql`${k}`), sql`, `)}))`;

/** The owner's preset (price range, 2+ bedrooms, 2+ parking spaces) for lists without a filter: home, opportunities, guide, alerts. */
const inPresetRange = sql`(${p.salePriceCents} between ${reais(PRESET.precoMin)} and ${reais(PRESET.precoMax)} and ${p.bedrooms} >= ${PRESET.quartosMin} and coalesce(${p.areaM2}, ${PRESET.areaMin}) >= ${PRESET.areaMin} and ${inRegion} is not false)`;
export const inPreset = sql`(${inPresetRange} and ${p.parking} >= ${PRESET.vagasMin})`;
/** The same preset for listings that do not state their parking spaces. */
export const inPresetNoParking = sql`(${inPresetRange} and ${p.parking} is null)`;

/** Saved homes were chosen by the owner: the values that are only the preset do not hide them. */
function withoutPreset(f: Filter): Filter {
  const out = { ...f, naRegiao: false };
  for (const k of Object.keys(PRESET) as Array<keyof typeof PRESET>) if (out[k] === PRESET[k]) out[k] = undefined;
  return out;
}

/** Every filter field as SQL on `properties` (shared by list, map, saved searches and alerts). */
export function whereFor(filter: Filter, opts: { ignoreBbox?: boolean; ids?: number[] } = {}): SQL {
  const f = filter.favoritos ? withoutPreset(filter) : filter;
  const c: Array<SQL | undefined> = [sql`${p.listingCount} > 0`, onSale];
  c.push(f.incluirIndisponiveis ? undefined : sql`${p.status} <> 'indisponivel'`);
  if (opts.ids) c.push(opts.ids.length ? inArray(p.id, opts.ids) : sql`false`);
  if (f.q) {
    const term = `%${escapeLike(normalizeText(f.q))}%`;
    c.push(sql`(${p.search} like ${term} or ${p.neighborhoodKey} like ${term} or lower(coalesce(${p.regional}, '')) like ${term})`);
  }
  if (f.bairros.length) c.push(inArray(p.neighborhoodKey, f.bairros.map(normalizeText)));
  if (f.regionais.length) c.push(inArray(p.regional, f.regionais));
  if (f.perto) {
    const [lat, lng] = f.perto.split(",").map(Number);
    c.push(sql`ST_DWithin(${p.geom}::geography, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography, ${(f.raioKm ?? 2) * 1000})`);
  }
  const box = !opts.ignoreBbox && parseBbox(f.bbox);
  if (box) c.push(sql`${p.geom} && ST_MakeEnvelope(${box.west}, ${box.south}, ${box.east}, ${box.north}, 4326)`);
  const range = (col: AnyPgColumn, min?: number, max?: number) => {
    if (min != null) c.push(gte(col, reais(min)));
    if (max != null) c.push(lte(col, reais(max)));
  };
  range(p.condoCents, f.condoMin, f.condoMax);
  range(p.iptuMonthlyCents, f.iptuMin, f.iptuMax);
  range(p.salePriceCents, f.precoMin, f.precoMax);
  if (f.precoM2Max != null) c.push(lte(p.salePriceM2Cents, reais(f.precoM2Max)));
  // A home that does not state its area stays visible, as on the home page.
  if (f.areaMin != null) c.push(sql`(${p.areaM2} is null or ${p.areaM2} >= ${f.areaMin})`);
  if (f.areaMax != null) c.push(lte(p.areaM2, f.areaMax));
  if (f.quartosMin != null) c.push(gte(p.bedrooms, f.quartosMin));
  if (f.quartosMax != null) c.push(lte(p.bedrooms, f.quartosMax));
  if (f.suitesMin != null) c.push(gte(p.suites, f.suitesMin));
  if (f.banheirosMin != null) c.push(gte(p.bathrooms, f.banheirosMin));
  if (f.semVaga) c.push(sql`${p.parking} is null`);
  else if (f.vagasMin != null) c.push(gte(p.parking, f.vagasMin));
  if (f.tipos.length) c.push(inArray(p.type, f.tipos));
  if (f.caracteristicas.length) c.push(arrayContains(p.features, f.caracteristicas));
  if (f.recentesDias) c.push(sql`${p.firstSeenAt} >= now() - make_interval(days => ${f.recentesDias})`);
  if (f.atualizadosDias) c.push(sql`${p.updatedAt} >= now() - make_interval(days => ${f.atualizadosDias})`);
  if (f.reducao) c.push(sql`${p.saleDropBp} > 0 and ${p.saleDroppedAt} >= now() - interval '60 days'`);
  if (f.anunciante) c.push(arrayContains(p.advertiserTypes, [f.anunciante]));
  if (f.localizacao === "confirmada") c.push(inArray(p.geoPrecision, ["exata"]));
  if (f.localizacao === "aproximada") c.push(sql`(${p.geoPrecision} is null or ${p.geoPrecision} in ('rua', 'bairro', 'aproximada'))`);
  if (f.custoCompleto) c.push(sql`${p.condoCents} is not null and ${p.iptuMonthlyCents} is not null`);
  if (f.riscoMax) c.push(inArray(p.riskLevel, RISK_ORDER.slice(0, RISK_ORDER.indexOf(f.riscoMax) + 1)));
  if (f.semInundacao) c.push(sql`${p.analyzedAt} is not null and coalesce(${p.floodLevel}, 0) = 0`);
  if (f.notaMin) c.push(gte(p.saleEvalScore, GRADE_MIN[f.notaMin]));
  if (f.deslocamentoMax != null) c.push(sql`${p.commuteMinutes} <= ${f.deslocamentoMax}`);
  if (f.academiaTipo === "rede") {
    c.push(sql`${p.gymWalkM} is not null and exists (select 1 from jsonb_array_elements(${p.placesSummary}#>'{nearby,academia}') g
      where g->>'tier' in ('rede', 'rede_local') and (g->>'walkM')::numeric <= ${f.academiaMax ?? WALK_LIMIT_M})`);
  } else if (f.academiaMax != null) c.push(lte(p.gymWalkM, f.academiaMax));
  if (f.localMin) c.push(inArray(sql`${p.placesSummary}->>'label'`, LABELS.slice(0, LABELS.indexOf(f.localMin) + 1)));
  if (f.vilaMin != null) c.push(sql`(${p.placesSummary}->'surroundings'->>'distanceM')::numeric >= ${f.vilaMin}`);
  if (f.naRegiao) c.push(sql`${inRegion} is not false`);
  // Only homes estimated as noisy are hidden: an unknown noise is not a reason to drop an offer.
  if (f.semBarulho) c.push(sql`coalesce(${p.placesSummary}->'noise'->>'level', '') <> 'alto'`);
  if (f.carregador) c.push(sql`${p.features} && array['carregador_eletrico','preparo_carregador']::text[]`);
  if (f.oportunidades) c.push(sql`${p.saleOpportunityScore} > 0`);
  if (f.favoritos) c.push(sql`exists (select 1 from favorites fv where fv.property_id = ${p.id})`);
  if (f.fontes.length) c.push(arrayOverlaps(p.sourceKeys, f.fontes));
  return and(...c.filter((x): x is SQL => Boolean(x)))!;
}

/** The chosen order, after sending 2-bedroom homes without a compensation to the end when asked. */
function orderFor(f: Filter): SQL[] {
  const last = sql`(${p.bedrooms} = 2 and ${p.saleEval}->'twoBedroom'->>'worthwhile' = 'false') is true`;
  return f.quartosCompensam ? [last, ...sortFor(f)] : sortFor(f);
}

function sortFor(f: Filter): SQL[] {
  const nulls = (col: SQL | AnyPgColumn, dir: "asc" | "desc" = "asc") => sql`${col} ${sql.raw(dir)} nulls last`;
  const opp = p.saleOpportunityScore;
  const grade = nulls(p.saleEvalScore, "desc");
  switch (f.ordem) {
    case "menor_preco": return [nulls(p.salePriceCents), asc(p.id)];
    case "menor_preco_m2": return [nulls(p.salePriceM2Cents), asc(p.id)];
    case "maior_area": return [nulls(p.areaM2, "desc"), asc(p.id)];
    case "recentes": return [desc(p.firstSeenAt), asc(p.id)];
    case "maior_reducao": return [nulls(p.saleDropBp, "desc"), asc(p.id)];
    case "menor_risco": return [nulls(p.riskScore), asc(p.id)];
    case "melhor_avaliacao": return [grade, desc(opp), asc(p.id)];
    case "menor_deslocamento": return [nulls(p.commuteMinutes), grade, asc(p.id)];
    case "melhor_localizacao": return [nulls(p.locationScore, "desc"), grade, asc(p.id)];
    case "academia_perto": return [nulls(p.gymWalkM), nulls(p.locationScore, "desc"), asc(p.id)];
    case "oportunidade": return [desc(opp), nulls(p.salePriceM2Cents), asc(p.id)];
    // Relevance: listings that state EV charging come first (owner priority), then opportunities.
    default: return [sql`(${p.status} = 'ativo') desc`, sql`(${p.features} && array['carregador_eletrico','preparo_carregador']::text[]) desc`, desc(opp), desc(p.firstSeenAt), asc(p.id)];
  }
}

/** The source hides the street and no other listing of the same home states it. */
export const addressHidden = sql<boolean>`(exists (select 1 from listings l where l.property_id = "properties"."id" and l.address_hidden and l.number is null)
  and not exists (select 1 from listings l where l.property_id = "properties"."id" and l.street is not null and (l.number is not null or not l.address_hidden)))`;

export const cardColumns = {
  id: p.id, title: p.title, type: p.type, neighborhood: p.neighborhood, regional: p.regional, street: p.street, number: p.number, photo: p.photo,
  condoCents: p.condoCents, iptuMonthlyCents: p.iptuMonthlyCents, areaM2: p.areaM2, bedrooms: p.bedrooms, suites: p.suites, bathrooms: p.bathrooms, parking: p.parking,
  features: p.features, sourceKeys: p.sourceKeys, listingCount: p.listingCount, status: p.status, isDemo: p.isDemo, lastSeenAt: p.lastSeenAt,
  firstSeenAt: p.firstSeenAt, lat: p.lat, lng: p.lng, geoPrecision: p.geoPrecision,
  riskScore: p.riskScore, riskLevel: p.riskLevel, commuteMinutes: p.commuteMinutes,
  forSale: p.forSale, salePriceCents: p.salePriceCents, salePriceM2Cents: p.salePriceM2Cents, saleDropBp: p.saleDropBp, saleDroppedAt: p.saleDroppedAt,
  saleOpportunity: p.saleOpportunity, saleOpportunityScore: p.saleOpportunityScore,
  saleEvalScore: p.saleEvalScore,
  locationScore: p.locationScore, gymWalkM: p.gymWalkM, inRegion: p.inRegion, floor: p.floor,
  /** Label of the walking analysis (src/domain/places.ts), qualified for the same reason as the photos below. */
  locationLabel: sql<string | null>`"properties"."places_summary"->>'label'`,
  /** Only the nearest gym, supermarket and drugstore, in the shape `nearestOf` reads. */
  places: sql<unknown>`case when "properties"."places_summary" is null then null else jsonb_build_object('approximate', "properties"."places_summary"->'approximate', 'nearby', jsonb_build_object(
    'academia', "properties"."places_summary"#>'{nearby,academia}', 'supermercado', jsonb_build_array("properties"."places_summary"#>'{nearby,supermercado,0}'), 'drogaria', jsonb_build_array("properties"."places_summary"#>'{nearby,drogaria,0}'))) end`,
  addressHidden,
  /** Up to 12 photos of the listing with the most photos (card carousel). The outer column is
   *  written qualified on purpose: Drizzle renders select-list columns unqualified, and a bare
   *  "id" inside this subquery would resolve to listings.id (every card got the wrong photos). */
  photos: sql<string[] | null>`(select l.photos[1:12] from listings l where l.property_id = "properties"."id" and cardinality(l.photos) > 0 order by cardinality(l.photos) desc limit 1)`,
};
type CardColumn = Exclude<keyof typeof cardColumns, "photos" | "locationLabel" | "places" | "addressHidden">;
export type PropertyCard = { [K in CardColumn]: (typeof cardColumns)[K]["_"]["data"] | null } & { id: number; features: string[]; sourceKeys: string[]; photos: string[] | null; locationLabel: string | null; places: unknown; addressHidden: boolean };

export const PAGE_SIZE = 24;

export type SearchStats = {
  total: number; avgAreaM2: number | null; new24h: number; located: number;
  /** Other matches that do not state their parking spaces (0 when the filter does not ask for them). */
  noParking: number;
  avgPriceCents: number | null; minPriceCents: number | null; medianPriceM2Cents: number | null;
};

export async function searchProperties(f: Filter, page = 1): Promise<{ items: PropertyCard[]; stats: SearchStats; pages: number }> {
  const db = getDb();
  const where = whereFor(f);
  const asksParking = f.vagasMin != null && !f.semVaga;
  const [items, [stats], noParking] = await Promise.all([
    db.select(cardColumns).from(p).where(where).orderBy(...orderFor(f)).limit(PAGE_SIZE).offset((Math.max(1, page) - 1) * PAGE_SIZE),
    db
      .select({
        total: sql<number>`count(*)::int`,
        avgAreaM2: sql<number | null>`round(avg(${p.areaM2})::numeric, 1)::float`,
        new24h: sql<number>`count(*) filter (where ${p.firstSeenAt} >= now() - interval '24 hours')::int`,
        located: sql<number>`count(${p.geom})::int`,
        avgPriceCents: sql<number | null>`round(avg(${p.salePriceCents}))::bigint`,
        minPriceCents: sql<number | null>`min(${p.salePriceCents})`,
        medianPriceM2Cents: sql<number | null>`(percentile_cont(0.5) within group (order by ${p.salePriceM2Cents}))::int`,
      })
      .from(p)
      .where(where),
    asksParking ? db.$count(p, whereFor({ ...f, semVaga: true })) : 0,
  ]);
  const st = { ...stats!, noParking, avgPriceCents: stats!.avgPriceCents == null ? null : Number(stats!.avgPriceCents), minPriceCents: stats!.minPriceCents == null ? null : Number(stats!.minPriceCents) };
  return { items: items as PropertyCard[], stats: st, pages: Math.max(1, Math.ceil(st.total / PAGE_SIZE)) };
}

export type MapPoint = { id: number; lat: number; lng: number; priceCents: number | null; precision: string | null; risk: string | null; demo: boolean; drop: boolean; opp: number };

/** Every located match (the map clusters them client-side); capped for safety. */
export async function mapPoints(f: Filter): Promise<MapPoint[]> {
  const rows = await getDb()
    .select({ id: p.id, lat: p.lat, lng: p.lng, priceCents: p.salePriceCents, precision: p.geoPrecision, risk: p.riskLevel, demo: p.isDemo, dropBp: p.saleDropBp, opp: p.saleOpportunityScore })
    .from(p)
    .where(and(whereFor(f, { ignoreBbox: true }), sql`${p.geom} is not null`))
    .limit(5000);
  return rows.map((r) => ({ id: r.id, lat: r.lat!, lng: r.lng!, priceCents: r.priceCents == null ? null : Number(r.priceCents), precision: r.precision, risk: r.risk, demo: r.demo, drop: (r.dropBp ?? 0) > 0, opp: r.opp }));
}

/** Matching property ids among candidates (saved-search notifications). */
export async function matchingIds(f: Filter, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await getDb().select({ id: p.id }).from(p).where(whereFor(f, { ids }));
  return rows.map((r) => r.id);
}

/** Options for the filter panel: neighbourhoods and regionais with counts, sources in use. */
export async function facets(): Promise<{ bairros: Array<{ name: string; count: number }>; regionais: Array<{ name: string; count: number }>; fontes: string[] }> {
  const db = getDb();
  const active = sql`${p.listingCount} > 0 and ${p.status} <> 'indisponivel' and ${onSale}`;
  const [bairros, regionais, fontes] = await Promise.all([
    db.select({ name: sql<string>`min(${p.neighborhood})`, count: sql<number>`count(*)::int` }).from(p).where(and(active, sql`${p.neighborhoodKey} is not null`)).groupBy(p.neighborhoodKey).orderBy(sql`min(${p.neighborhood})`),
    db.select({ name: sql<string>`${p.regional}`, count: sql<number>`count(*)::int` }).from(p).where(and(active, sql`${p.regional} is not null`)).groupBy(p.regional).orderBy(p.regional),
    db.select({ key: sql<string>`distinct unnest(${p.sourceKeys})` }).from(p).where(active),
  ]);
  return { bairros, regionais: regionais as Array<{ name: string; count: number }>, fontes: fontes.map((x) => x.key).sort() };
}
