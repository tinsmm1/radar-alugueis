import "server-only";
import { and, asc, desc, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import { RECENT_HOURS } from "@/domain/opportunity";
import { cardColumns, inPreset, onSale, type PropertyCard } from "../search";

export type OpportunityTab = "melhores" | "reducao" | "abaixo" | "recentes" | "m2";

const p = properties;
const active = sql`${p.status} = 'ativo' and ${p.listingCount} > 0 and ${onSale} and ${inPreset}`;

const TABS: Record<OpportunityTab, { where: SQL; order: SQL[] }> = {
  melhores: { where: sql`${p.saleEvalScore} >= 65`, order: [desc(p.saleEvalScore), desc(p.saleOpportunityScore), asc(p.id)] },
  reducao: { where: sql`${p.saleDropBp} > 0 and ${p.saleDroppedAt} >= now() - interval '30 days'`, order: [desc(p.saleDropBp), desc(p.saleDroppedAt)] },
  abaixo: { where: sql`${p.saleOpportunity} @> '{"signals":[{"kind":"abaixo_mercado"}]}'::jsonb`, order: [desc(p.saleOpportunityScore), asc(p.salePriceM2Cents)] },
  recentes: { where: sql`${p.firstSeenAt} >= now() - make_interval(hours => ${RECENT_HOURS})`, order: [desc(p.firstSeenAt)] },
  m2: { where: sql`${p.salePriceM2Cents} is not null and ${p.areaM2} >= 20`, order: [asc(p.salePriceM2Cents), asc(p.id)] },
};

/** Properties of one detector tab (active only), best first. */
export async function opportunityList(tab: OpportunityTab, limit = 48): Promise<PropertyCard[]> {
  const t = TABS[tab];
  const rows = await getDb().select(cardColumns).from(p).where(and(active, t.where)).orderBy(...t.order).limit(limit);
  return rows as PropertyCard[];
}

/** How many properties each tab has (for the tab labels). */
export async function opportunityCounts(): Promise<Record<OpportunityTab, number>> {
  const count = (tab: OpportunityTab) => sql<number>`count(*) filter (where ${TABS[tab].where})::int`;
  const [r] = await getDb()
    .select({ melhores: count("melhores"), reducao: count("reducao"), abaixo: count("abaixo"), recentes: count("recentes"), m2: count("m2") })
    .from(p)
    .where(active);
  return r ?? { melhores: 0, reducao: 0, abaixo: 0, recentes: 0, m2: 0 };
}
