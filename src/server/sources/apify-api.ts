import "server-only";
import { taskDeal } from "@/domain/actor-input";
import { API, call, data, FINISHED, rawText, isDirectRobot, taskPath } from "./apify-client";

/** Apify calls of the bulk collection (runs, datasets by page, account credit). */
type Obj = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const id = (v: string) => encodeURIComponent(v);

export type RunInfo = { id: string; status: string; finished: boolean; startedAt: string; datasetId: string | null };

function toRun(raw: unknown): RunInfo | null {
  const r = data(raw);
  if (!text(r.id)) return null;
  const status = text(r.status);
  return { id: text(r.id), status, finished: FINISHED.has(status) || status === "FAILED", startedAt: text(r.startedAt) || new Date(0).toISOString(), datasetId: text(r.defaultDatasetId) || null };
}

/** Robot behind a task: its public name and price. */
export async function taskActor(task: string): Promise<{ username: string; name: string; pricingInfos: unknown; rent: boolean }> {
  const info = data(await call(taskPath(task)));
  // A store robot run directly: the answer is the robot itself, and the Radar only asks it for sales.
  if (isDirectRobot(task)) return { username: text(info.username), name: text(info.name), pricingInfos: info.pricingInfos, rent: false };
  const actId = text(info.actId);
  if (!actId) throw new Error("Não foi possível identificar o robô da tarefa no Apify.");
  const act = data(await call(`${API}/acts/${id(actId)}`));
  return { username: text(act.username), name: text(act.name), pricingInfos: act.pricingInfos, rent: taskDeal(info.input) === "RENTAL" };
}

export const lastRun = async (task: string): Promise<RunInfo | null> => toRun(await call(`${taskPath(task)}/runs/last`, { notFound: "null" }));
/** Null when Apify no longer keeps the run (7 days on the free plan). */
export const runInfo = async (runId: string): Promise<RunInfo | null> => toRun(await call(`${API}/actor-runs/${id(runId)}`, { notFound: "null" }));

/** What the robot itself says about a run (its last message and the end of its log), to find out why it brought little. */
export async function runReport(runId: string): Promise<{ status: string; message: string; items: number | null; datasetId: string; log: string } | null> {
  const r = data(await call(`${API}/actor-runs/${id(runId)}`, { notFound: "null" }));
  if (!text(r.id)) return null;
  const set = data(await call(`${API}/datasets/${id(text(r.defaultDatasetId))}`, { notFound: "null" }));
  return { status: text(r.status), message: text(r.statusMessage).slice(0, 500), items: typeof set.itemCount === "number" ? set.itemCount : null, datasetId: text(r.defaultDatasetId), log: (await rawText(`${API}/actor-runs/${id(runId)}/log`)).slice(-6_000) };
}

/** Rows `offset`..`offset + limit`, exactly as pushed: "clean" could return fewer and break the paging. */
export async function datasetPage(datasetId: string, offset: number, limit: number): Promise<unknown[]> {
  const rows = await call(`${API}/datasets/${id(datasetId)}/items?format=json&offset=${offset}&limit=${limit}`, { notFound: "null" });
  return Array.isArray(rows) ? rows : [];
}

/** Credit used in the billing cycle and its dates (calendar month when Apify does not say). */
export async function accountCredit(now: Date): Promise<{ usedUsd: number; accountLimitUsd: number | null; cycleStart: Date; cycleEnd: Date }> {
  const l = data(await call(`${API}/users/me/limits`));
  const cycle = (l.monthlyUsageCycle ?? {}) as Obj;
  const used = ((l.current ?? {}) as Obj).monthlyUsageUsd;
  const max = ((l.limits ?? {}) as Obj).maxMonthlyUsageUsd;
  // Without the usage there is no safe budget: better no run than one above the free credit.
  if (typeof used !== "number") throw new Error("O Apify não informou o uso do mês.");
  const date = (v: unknown, fallback: Date) => (Number.isNaN(Date.parse(text(v))) ? fallback : new Date(text(v)));
  return {
    usedUsd: used,
    accountLimitUsd: typeof max === "number" ? max : null,
    cycleStart: date(cycle.startAt, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))),
    cycleEnd: date(cycle.endAt, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))),
  };
}

/** Starts the task with its input overridden and the caps enforced by Apify itself; returns the run's id. */
export async function startRun(task: string, input: Obj, caps: { maxItems: number; maxTotalChargeUsd: number }): Promise<string> {
  const q = new URLSearchParams({ maxItems: String(caps.maxItems), maxTotalChargeUsd: String(caps.maxTotalChargeUsd) });
  const run = toRun(await call(`${taskPath(task)}/runs?${q.toString()}`, { method: "POST", body: input }));
  if (!run) throw new Error("O Apify não confirmou o início da execução.");
  return run.id;
}
