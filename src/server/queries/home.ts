import "server-only";
import { and, desc, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import type { Evaluation } from "@/domain/evaluation";
import { bairroKey, REGION_BAIRROS } from "@/domain/region";
import { normalizeText } from "@/domain/text";
import { cardColumns, inPreset, inPresetNoParking, onSale, type PropertyCard } from "../search";

const p = properties;
const NAMES = REGION_BAIRROS.filter((b) => b.defaultSelected).flatMap((b) => [b.name, ...b.aliases, ...(b.zapName ? [b.zapName] : [])]);
const KEYS = [...new Set(NAMES.flatMap((n) => [normalizeText(n), bairroKey(n)]))];
/** The walking analysis stores in_region; before it runs, the bairro name decides. */
const inRegion = sql`coalesce(${p.inRegion}, ${p.neighborhoodKey} in (${sql.join(KEYS.map((k) => sql`${k}`), sql`, `)}))`;
/** Midnight of yesterday in São Paulo. */
const YESTERDAY = sql`((date_trunc('day', now() at time zone 'America/Sao_Paulo') - interval '1 day') at time zone 'America/Sao_Paulo')`;

export type HomeNews = {
  /** Found since yesterday, best grade first. */
  fresh: PropertyCard[];
  freshCount: number;
  /** Found in the last 7 days, without the ones above. */
  week: PropertyCard[];
  weekCount: number;
  /** Found in 7 days within the preset but without the parking spaces stated. */
  noParkingCount: number;
};

/** 3+ bedroom apartments in the region of interest first seen since yesterday and in the last 7 days. */
export async function newInRegion(limit = 8): Promise<HomeNews> {
  const db = getDb();
  const region = and(onSale, inRegion, sql`${p.status} = 'ativo' and ${p.listingCount} > 0`);
  const scope = and(region, inPreset, sql`${p.bedrooms} >= 3`);
  const isFresh = sql`${p.firstSeenAt} >= ${YESTERDAY}`;
  const isWeek = sql`${p.firstSeenAt} < ${YESTERDAY} and ${p.firstSeenAt} >= now() - interval '7 days'`;
  const list = (when: SQL) => db.select(cardColumns).from(p).where(and(scope, when)).orderBy(sql`${p.saleEvalScore} desc nulls last`, desc(p.firstSeenAt), p.id).limit(limit);
  const [fresh, week, [n], noParkingCount] = await Promise.all([
    list(isFresh),
    list(isWeek),
    db.select({ fresh: sql<number>`count(*) filter (where ${isFresh})::int`, week: sql<number>`count(*) filter (where ${isWeek})::int` }).from(p).where(scope),
    db.$count(p, and(region, inPresetNoParking, sql`${p.firstSeenAt} >= now() - interval '7 days'`)),
  ]);
  return { fresh: fresh as PropertyCard[], freshCount: n?.fresh ?? 0, week: week as PropertyCard[], weekCount: n?.week ?? 0, noParkingCount };
}

export type TwoBedroomPick = { card: PropertyCard; reasons: string[] };

/** 2-bedroom apartments of the region whose price, location or state makes up for the missing room, best grade first. */
export async function worthTwoBedrooms(limit = 4): Promise<TwoBedroomPick[]> {
  const rows = await getDb()
    .select({ card: cardColumns, evaluation: p.saleEval })
    .from(p)
    .where(and(onSale, inRegion, inPreset, sql`${p.status} = 'ativo' and ${p.listingCount} > 0 and ${p.bedrooms} = 2 and ${p.saleEval}->'twoBedroom'->>'worthwhile' = 'true'`))
    .orderBy(sql`${p.saleEvalScore} desc nulls last`, p.id)
    .limit(limit);
  return rows.map((r) => ({ card: r.card as PropertyCard, reasons: (r.evaluation as Evaluation).twoBedroom?.reasons ?? [] }));
}

export type FollowedDrop = { id: number; title: string | null; neighborhood: string | null; photo: string | null; priceCents: number | null; dropBp: number; droppedAt: Date; isDemo: boolean };

/** Price drops in the last 30 days on favourites, followed prices and properties in the funnel (not discarded). */
export async function followedDrops(limit = 6): Promise<FollowedDrop[]> {
  const rows = await getDb()
    .select({ id: p.id, title: p.title, neighborhood: p.neighborhood, photo: p.photo, priceCents: p.salePriceCents, dropBp: p.saleDropBp, droppedAt: p.saleDroppedAt, isDemo: p.isDemo })
    .from(p)
    .where(
      and(
        onSale,
        sql`${p.status} = 'ativo' and ${p.saleDropBp} > 0 and ${p.saleDroppedAt} >= now() - interval '30 days'`,
        sql`(exists (select 1 from favorites f where f.property_id = ${p.id})
          or exists (select 1 from price_watches w where w.property_id = ${p.id} and w.mode = 'compra')
          or exists (select 1 from property_tracking t where t.property_id = ${p.id} and t.stage <> 'descartado'))
          and not exists (select 1 from property_tracking t where t.property_id = ${p.id} and t.stage = 'descartado')`,
      ),
    )
    .orderBy(desc(p.saleDroppedAt), p.id)
    .limit(limit);
  return rows.map((r) => ({ ...r, dropBp: r.dropBp!, droppedAt: r.droppedAt! }));
}
