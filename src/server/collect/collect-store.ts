import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { readCollectState, type CollectState } from "@/domain/collect-state";
import { regionBairro } from "@/domain/region";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * State of the bulk collection of an Apify source. It lives under `coleta` in the source's JSON
 * column (`assessment`, only used by portal rows otherwise), so it goes away with the source.
 */
export const stateOf = (json: unknown): CollectState => readCollectState(json && typeof json === "object" ? (json as { coleta?: unknown }).coleta : null);

export async function loadState(sourceId: number): Promise<CollectState> {
  const [row] = await getDb().select({ json: sources.assessment }).from(sources).where(eq(sources.id, sourceId)).limit(1);
  return stateOf(row?.json);
}

export async function writeState(sourceId: number, state: CollectState, tx?: Tx): Promise<void> {
  await (tx ?? getDb()).update(sources).set({ assessment: { coleta: state } }).where(eq(sources.id, sourceId));
}

/** Active listings of a source by bairro of the region. */
export async function activeByBairro(sourceId: number): Promise<Record<string, number>> {
  const { rows } = await getDb().execute<{ nb: string | null; n: number }>(sql`select neighborhood as nb, count(*)::int as n from listings where source_id = ${sourceId} and status = 'ativo' and not is_demo group by 1`);
  const out: Record<string, number> = {};
  for (const r of rows) {
    const name = regionBairro(r.nb)?.name;
    if (name) out[name] = (out[name] ?? 0) + Number(r.n);
  }
  return out;
}
