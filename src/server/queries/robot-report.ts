import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { scrubContacts } from "@/domain/text";
import { stateOf } from "../collect/collect-store";
import { runReport } from "../sources/apify-api";

export type RobotReport = { source: string; status: string; message: string; items: number | null; log: string };

/** Last run of each active robot in its own words, read live from Apify (only when the owner asks). */
export async function robotReports(): Promise<RobotReport[]> {
  const rows = await getDb().select({ name: sources.name, state: sources.assessment }).from(sources).where(and(eq(sources.adapter, "apify"), eq(sources.status, "ativa")));
  const out: RobotReport[] = [];
  for (const r of rows) {
    const run = stateOf(r.state).run;
    if (!run) continue;
    const report = await runReport(run.id).catch((err: Error) => ({ status: "sem resposta", message: err.message, items: null, log: "" }));
    if (report) out.push({ source: r.name, ...report, log: scrubContacts(report.log) });
  }
  return out;
}
