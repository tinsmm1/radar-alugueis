import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { notifications } from "@/db/schema";
import { PRESET } from "@/domain/filters";
import { PROPERTY_TYPES } from "@/domain/listing";
import { maxPriceFor } from "@/domain/affordability";
import { locatedWorkplaces } from "@/domain/profile";
import { loadProfile } from "../profile";

const MIN_SCORE = { A: 80, B: 70 } as const;
/** An active, real apartment for sale within the owner's preset. */
const onSaleNow = sql`p.status = 'ativo' and not p.is_demo and p.for_sale and (p.type is null or p.type in (${sql.join(PROPERTY_TYPES.map((t) => sql`${t}`), sql`, `)})) and p.sale_price_cents between ${PRESET.precoMin * 100} and ${PRESET.precoMax * 100} and p.bedrooms >= ${PRESET.quartosMin} and p.parking >= ${PRESET.vagasMin} and coalesce(p.area_m2, ${PRESET.areaMin}) >= ${PRESET.areaMin} and p.in_region is not false`;

/** Per run: only the very best few, so the inbox stays relevant. */
const MAX_PER_RUN = 3;
/** Never more "perfil" alerts than this in 24 h. */
const MAX_PER_DAY = 5;

/**
 * "Oportunidade para o seu perfil": an active, real offer that reaches the owner's grade, fits
 * the commute limit (when workplaces exist) and the money available (when informed), first
 * seen in the last 7 days. Notified once per property, ever. Needs a profile with
 * workplaces or a budget, otherwise every B offer would be news.
 */
export async function profileMatches(): Promise<number> {
  const profile = await loadProfile();
  const hasWork = locatedWorkplaces(profile).length > 0;
  const maxBuy = maxPriceFor(profile);
  if (!profile.alerts || (!hasWork && maxBuy == null)) return 0;
  const db = getDb();
  const [{ n: today } = { n: 0 }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from notifications where kind = 'perfil' and created_at > now() - interval '24 hours'`)).rows;
  const room = MAX_PER_DAY - Number(today);
  if (room <= 0) return 0;
  const { rows } = await db.execute<{ id: number; score: number; commute: number | null }>(sql`
    select p.id, p.sale_eval_score as score, p.commute_minutes as commute
    from properties p
    where ${onSaleNow}
      and p.sale_eval_score >= ${MIN_SCORE[profile.alertGrade]}
      and p.first_seen_at >= now() - interval '3 days'
      -- Relevance: a reliable grade (confidence not low), an exact address and photos.
      and coalesce(p.sale_eval->>'confidence', 'baixa') <> 'baixa'
      and (p.sale_eval->>'confidence' = 'alta' or p.sale_eval_score >= 80)
      and p.geo_precision = 'exata'
      and p.photo is not null
      -- Price far below the comparables is a warning sign (error, condition, scam), not news.
      and not exists (select 1 from jsonb_array_elements_text(coalesce(p.sale_eval->'cons', '[]'::jsonb)) c where c ilike '%desconfi%' or c ilike '%golpe%' or c ilike '%bom demais%')
      ${hasWork ? sql`and p.commute_minutes is not null and p.commute_minutes <= ${profile.maxCommuteMin}` : sql``}
      ${maxBuy != null ? sql`and p.sale_price_cents <= ${maxBuy}` : sql``}
      and not exists (select 1 from notifications n where n.dedup_key = 'perfil:compra:' || p.id)
    order by (p.features && array['carregador_eletrico','preparo_carregador']::text[]) desc, p.sale_eval_score desc, p.commute_minutes asc nulls last
    limit ${Math.min(MAX_PER_RUN, room)}`);
  if (!rows.length) return 0;
  const inserted = await db
    .insert(notifications)
    .values(rows.map((r) => ({ kind: "perfil", propertyId: r.id, dedupKey: `perfil:compra:${r.id}`, payload: { mode: "compra", score: Number(r.score), commuteMinutes: r.commute == null ? null : Number(r.commute) } })))
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  return inserted.length;
}

/**
 * EV charging is the owner's top priority and rare in listings: every real, active apartment that
 * states a charger (or prepared infrastructure) is notified once.
 */
export async function evChargerMatches(): Promise<number> {
  const db = getDb();
  const { rows } = await db.execute<{ id: number }>(sql`
    select p.id from properties p
    where ${onSaleNow}
      and p.features && array['carregador_eletrico','preparo_carregador']::text[]
      and not exists (select 1 from notifications n where n.dedup_key = 'carregador:compra:' || p.id)
    order by p.first_seen_at desc
    limit ${MAX_PER_RUN}`);
  if (!rows.length) return 0;
  const inserted = await db
    .insert(notifications)
    .values(rows.map((r) => ({ kind: "carregador", propertyId: r.id, dedupKey: `carregador:compra:${r.id}`, payload: { mode: "compra" } })))
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  return inserted.length;
}
