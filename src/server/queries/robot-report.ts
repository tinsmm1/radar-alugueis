import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { parseApifyItems } from "@/domain/apify";
import { dropReason } from "@/domain/collect-filters";
import { scrubContacts } from "@/domain/text";
import { getCollectFilters } from "../collect-filters";
import { stateOf } from "../collect/collect-store";
import { datasetPage, runReport } from "../sources/apify-api";

export type RobotReport = { source: string; status: string; message: string; items: number | null; dropped: Array<{ reason: string; n: number }>; log: string };

/** What was paid for and did not enter the base, by reason: where the credit goes. */
async function droppedOf(datasetId: string): Promise<RobotReport["dropped"]> {
  if (!datasetId) return [];
  const filters = await getCollectFilters();
  const count = new Map<string, number>();
  const add = (reason: string, n = 1) => count.set(reason, (count.get(reason) ?? 0) + n);
  for (let offset = 0; offset < 4_000; offset += 1_000) {
    const rows = await datasetPage(datasetId, offset, 1_000);
    const parsed = parseApifyItems(rows);
    for (const [reason, n] of Object.entries(parsed.skipped)) add(reason, n);
    for (const l of parsed.listings) {
      const why = dropReason(l, filters);
      if (why) add(why);
    }
    if (rows.length < 1_000) break;
  }
  return [...count].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n).slice(0, 25);
}

/** Last run of each active robot in its own words, read live from Apify (only when the owner asks). */
export async function robotReports(): Promise<RobotReport[]> {
  const rows = await getDb().select({ name: sources.name, state: sources.assessment }).from(sources).where(and(eq(sources.adapter, "apify"), eq(sources.status, "ativa")));
  const out: RobotReport[] = [];
  for (const r of rows) {
    const run = stateOf(r.state).run;
    if (!run) continue;
    const report = await runReport(run.id).catch((err: Error) => ({ status: "sem resposta", message: err.message, items: null, datasetId: "", log: "" }));
    if (report) out.push({ source: r.name, status: report.status, message: report.message, items: report.items, dropped: await droppedOf(report.datasetId).catch(() => []), log: scrubContacts(report.log) });
  }
  return out;
}
