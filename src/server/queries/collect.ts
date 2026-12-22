import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { FREE_CREDIT_USD, RESERVE } from "@/domain/apify-budget";
import { previewPlan } from "@/domain/collect-plan";
import type { CollectState } from "@/domain/collect-state";
import { regionBairro } from "@/domain/region";
import { activeByBairro, stateOf } from "../collect/collect-store";
import { getCollectFilters } from "../collect-filters";
import { nextScheduledRuns } from "./admin";

export type BairroCount = { name: string; active: number; three: number };
export type BulkSourceView = {
  id: number;
  name: string;
  sweep: CollectState["sweep"];
  run: CollectState["run"];
  note: string | null;
  credit: { usedUsd: number; leftUsd: number; budgetUsd: number; cycleEnd: string; at: string } | null;
  /** What the next collection will do. */
  next: string | null;
};
export type CollectOverview = { total: number; newToday: number; byBairro: BairroCount[]; nextRun: Date; sources: BulkSourceView[] };

/** Data of the "Coleta" card: the base by bairro and, per bulk source, sweep, credit and next step. No network. */
export async function collectOverview(now = new Date()): Promise<CollectOverview> {
  const db = getDb();
  const [counts, today, rows, filters] = await Promise.all([
    db.execute<{ nb: string | null; active: number; three: number }>(sql`select neighborhood as nb, count(*)::int as active, count(*) filter (where bedrooms >= 3)::int as three from properties where status = 'ativo' and for_sale and not is_demo and listing_count > 0 group by 1`),
    db.execute<{ n: number }>(sql`select count(*)::int as n from properties where status = 'ativo' and for_sale and not is_demo and (first_seen_at at time zone 'America/Sao_Paulo')::date = (${now.toISOString()}::timestamptz at time zone 'America/Sao_Paulo')::date`),
    db.select().from(sources).where(and(eq(sources.adapter, "apify"), eq(sources.status, "ativa"))),
    getCollectFilters(),
  ]);
  const byName = new Map<string, BairroCount>();
  for (const r of counts.rows) {
    const name = regionBairro(r.nb)?.name ?? "Outros ou sem bairro";
    const c = byName.get(name) ?? { name, active: 0, three: 0 };
    byName.set(name, { name, active: c.active + Number(r.active), three: c.three + Number(r.three) });
  }
  const [nextRun] = nextScheduledRuns(now, 1);
  const views = await Promise.all(
    rows.map(async (s): Promise<BulkSourceView> => {
      const state = stateOf(s.assessment);
      const c = state.credit;
      const budgetUsd = Math.min(FREE_CREDIT_USD, c?.limitUsd ?? FREE_CREDIT_USD) * (1 - RESERVE);
      const reading = state.run && !state.run.ingested;
      const plan = c && !reading ? previewPlan(state, filters, await activeByBairro(s.id), nextRun) : null;
      return {
        id: s.id, name: s.name, sweep: state.sweep, run: state.run, note: state.note,
        credit: c ? { usedUsd: c.usedUsd, leftUsd: Math.max(0, budgetUsd - c.usedUsd), budgetUsd, cycleEnd: c.cycleEnd, at: c.at } : null,
        next: reading ? "Ler os anúncios da execução já iniciada e planejar a seguinte." : (plan?.reason ?? null),
      };
    }),
  );
  const byBairro = [...byName.values()].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name, "pt-BR"));
  return { total: byBairro.reduce((a, b) => a + b.active, 0), newToday: Number(today.rows[0]?.n ?? 0), byBairro, nextRun, sources: views };
}
