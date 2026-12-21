import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import { belowMarket, buildStats, comparableMedian, opportunity, type Comparable } from "@/domain/opportunity";
import { evaluate, type Evaluation } from "@/domain/evaluation";
import { riskIndex, type LocationFacts } from "@/domain/risk";
import type { CommuteSummary } from "@/domain/commute";
import { negotiation } from "@/domain/negotiation";
import { locatedWorkplaces, normalisedWeights, type Profile } from "@/domain/profile";
import { loadProfile } from "../profile";
import { onSale } from "../search";

type Row = {
  id: number; neighborhood: string | null; regional: string | null; type: string | null; bedrooms: number | null; areaM2: number | null; isDemo: boolean;
  salePriceCents: number | null; salePriceM2: number | null;
  saleDropBp: number | null; saleDroppedAt: Date | null; firstSeenAt: Date;
  analysis: unknown; parking: number | null; features: string[]; geoPrecision: string | null; sourceKeys: string[];
  initialSalePriceCents: number | null; commute: unknown; condoCents: number | null; iptuMonthlyCents: number | null;
};

const dropSince = (initial: number | null, now: number | null) => (initial && now && now < initial ? Math.round(((initial - now) / initial) * 10_000) : null);

const DAY = 86_400_000;
const recent = (bp: number | null, at: Date | null, now: Date) => (bp && at && now.getTime() - at.getTime() <= 30 * DAY ? bp : null);

const condoM2 = (r: Row) => (r.condoCents != null && r.condoCents > 0 && r.areaM2 ? Math.round(r.condoCents / r.areaM2) : null);

function condoVsMedian(r: Row, condoStats: ReturnType<typeof buildStats>): number | null {
  const own = condoM2(r);
  const med = own != null ? comparableMedian({ ...base(r), costPerM2: own }, condoStats) : null;
  return med && own != null ? Math.round(((med.median - own) / med.median) * 1000) / 10 : null;
}

/** Evaluation of one offer: price against its comparables plus the location and the home. */
function evaluationOf(r: Row, stats: ReturnType<typeof buildStats>, condoStats: ReturnType<typeof buildStats>, profile: Profile, now: Date): Evaluation {
  const own = r.salePriceM2;
  const med = own != null ? comparableMedian({ ...base(r), costPerM2: own }, stats) : null;
  const facts = (r.analysis ?? null) as LocationFacts | null;
  const priceVsMedianPct = med && own != null ? Math.round(((med.median - own) / med.median) * 1000) / 10 : null;
  const withProfile = locatedWorkplaces(profile).length > 0;
  const commute = withProfile ? ((r.commute ?? null) as CommuteSummary | null) : null;
  return evaluate({
    mode: "compra",
    recentDropBp: recent(r.saleDropBp, r.saleDroppedAt, now), costComplete: r.condoCents != null && r.iptuMonthlyCents != null, condoVsMedianPct: condoVsMedian(r, condoStats),
    priceVsMedianPct,
    commute, maxCommuteMin: profile.maxCommuteMin, expectCommute: withProfile,
    weights: withProfile ? normalisedWeights(profile, true) : undefined,
    negotiation: negotiation({
      askingCents: r.salePriceCents, priceVsMedianPct, sources: r.sourceKeys.length,
      daysOnMarket: Math.max(0, Math.floor((now.getTime() - r.firstSeenAt.getTime()) / DAY)),
      totalDropBp: dropSince(r.initialSalePriceCents, r.salePriceCents),
    }),
    comparables: med?.comparables ?? 0, comparableScope: med?.scope ?? null,
    facts, risk: facts ? riskIndex(facts) : null,
    parking: r.parking, featureCount: r.features.length, areaM2: r.areaM2, exactLocation: r.geoPrecision === "exata", sources: r.sourceKeys.length,
  });
}

const base = (r: Row): Omit<Comparable, "costPerM2"> => ({ id: r.id, neighborhood: r.neighborhood, regional: r.regional, type: r.type, bedrooms: r.bedrooms });

/**
 * Compares every apartment on sale with its comparables (same bairro, or the regional, and bedroom
 * band): asking price per m², price drops, fresh listings and the critical evaluation
 * (src/domain/evaluation.ts). Demo listings are compared only among themselves.
 */
export async function refreshOpportunities(now = new Date()): Promise<{ withSignals: number }> {
  const db = getDb();
  const profile = await loadProfile();
  const rows = (await db
    .select({
      id: properties.id, neighborhood: properties.neighborhood, regional: properties.regional, type: properties.type, bedrooms: properties.bedrooms, areaM2: properties.areaM2,
      isDemo: properties.isDemo, salePriceCents: properties.salePriceCents, salePriceM2: properties.salePriceM2Cents,
      saleDropBp: properties.saleDropBp, saleDroppedAt: properties.saleDroppedAt, firstSeenAt: properties.firstSeenAt,
      analysis: properties.analysis, parking: properties.parking, features: properties.features, geoPrecision: properties.geoPrecision, sourceKeys: properties.sourceKeys,
      initialSalePriceCents: properties.initialSalePriceCents, commute: properties.commute, condoCents: properties.condoCents, iptuMonthlyCents: properties.iptuMonthlyCents,
    })
    .from(properties)
    .where(sql`${properties.status} = 'ativo' and ${properties.listingCount} > 0 and ${onSale}`)) as Row[];

  const graded: Array<{ id: number; score: number; data: unknown; ev: Evaluation }> = [];
  for (const demo of [false, true]) {
    const market = rows.filter((r) => r.isDemo === demo);
    const priceStats = buildStats(market.map((r) => ({ ...base(r), costPerM2: r.salePriceM2 })));
    const condoStats = buildStats(market.map((r) => ({ ...base(r), costPerM2: condoM2(r) })));
    for (const r of market) {
      const o = opportunity({ dropBp: r.saleDropBp, droppedAt: r.saleDroppedAt, firstSeenAt: r.firstSeenAt, below: belowMarket({ ...base(r), costPerM2: r.salePriceM2 }, priceStats) }, now);
      graded.push({ id: r.id, score: o.score, data: o.signals.length ? o : null, ev: evaluationOf(r, priceStats, condoStats, profile, now) });
    }
  }
  for (let i = 0; i < graded.length; i += 500) {
    const values = sql.join(graded.slice(i, i + 500).map((u) => sql`(${u.id}::int, ${u.score}::smallint, ${JSON.stringify(u.data)}::jsonb, ${u.ev.score}::smallint, ${JSON.stringify(u.ev)}::jsonb)`), sql`, `);
    await db.execute(sql`update properties p set sale_opportunity_score = v.score, sale_opportunity = nullif(v.data, 'null'::jsonb), sale_eval_score = v.es, sale_eval = v.ev from (values ${values}) as v(id, score, data, es, ev) where p.id = v.id`);
  }
  // Signals only describe what is on offer now.
  await db.execute(sql`update properties set sale_opportunity_score = 0, sale_opportunity = null, sale_eval_score = null, sale_eval = null where (status <> 'ativo' or not for_sale) and (sale_opportunity_score <> 0 or sale_opportunity is not null or sale_eval is not null)`);
  return { withSignals: graded.filter((u) => u.score > 0).length };
}
