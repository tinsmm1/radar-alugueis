import "server-only";
import { and, eq } from "drizzle-orm";
import { apifyTaskId } from "@/domain/apify";
import { actorPricing, planRun, type RunPlan } from "@/domain/apify-budget";
import { actorFields, actorInput, taskDeal, type ActorFields, type Deal } from "@/domain/actor-input";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { optionalEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { safeFetch } from "../http";
import { getCollectFilters } from "../collect-filters";

export const API = "https://api.apify.com/v2";
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_ITEMS_READ = 5_000;
/** A new run starts only when the last one began this long ago (one run per day per task). */
const MIN_HOURS_BETWEEN_RUNS = 20;

/** Reason shown for a task that searches rentals. */
export const RENT_TASK = "Tarefa de aluguel: o Radar só busca imóveis à venda, então ela não é executada e todo o crédito fica para a compra.";

/** Thrown when the source cannot run yet (missing token): recorded as skipped, not failed. */
export class ApifySkip extends Error {}

function token(): string {
  const t = optionalEnv("APIFY_TOKEN");
  if (!t) throw new ApifySkip("Defina a variável APIFY_TOKEN para coletar pelo Apify.");
  return t;
}

/** "robo:usuario~nome": the source runs a store robot directly, without a task saved in the owner's Apify account. */
const DIRECT = /^robo:([\w.-]+~[\w.-]+)$/;
export const isDirectRobot = (task: string): boolean => DIRECT.test(task);

export function taskPath(task: string): string {
  const robot = DIRECT.exec(task);
  if (robot) return `${API}/acts/${encodeURIComponent(robot[1])}`;
  const id = apifyTaskId(task);
  if (!id) throw new Error("Identificador de tarefa do Apify inválido.");
  return `${API}/actor-tasks/${encodeURIComponent(id)}`;
}

/** Apify's own explanation of a refusal ("requires approval", "insufficient credit"...). */
function reason(body: Buffer): string | null {
  try {
    const message = (JSON.parse(body.toString("utf8")) as { error?: { message?: unknown } }).error?.message;
    return typeof message === "string" ? message.slice(0, 200) : null;
  } catch {
    return null;
  }
}

export async function call(url: string, opts: { method?: "GET" | "POST"; notFound?: "null"; body?: unknown } = {}): Promise<unknown> {
  const res = await safeFetch(url, {
    method: opts.method,
    body: opts.method === "POST" ? JSON.stringify(opts.body ?? {}) : undefined,
    maxBytes: MAX_BYTES,
    timeoutMs: 40_000,
    accept: "application/json",
    headers: { authorization: `Bearer ${token()}`, ...(opts.method === "POST" ? { "content-type": "application/json" } : {}) },
    allowRedirectTo: (u) => u.hostname.endsWith("apify.com"),
  });
  if (res.status === 404 && opts.notFound === "null") return null;
  if (res.status === 401 || res.status === 403 || res.status === 402) throw new Error(`O Apify recusou o pedido (HTTP ${res.status}). ${reason(res.body) ?? "Confira APIFY_TOKEN."}`);
  if (res.status === 404) throw new Error("Tarefa do Apify não encontrada ou ainda sem execução concluída.");
  if (res.status < 200 || res.status >= 300) throw new Error(`O Apify respondeu HTTP ${res.status}.`);
  try {
    return JSON.parse(res.body.toString("utf8")) as unknown;
  } catch {
    throw new Error("O Apify devolveu uma resposta que não é JSON.");
  }
}

/** Plain-text answers (the log of a run); empty when refused. */
export async function rawText(url: string): Promise<string> {
  const res = await safeFetch(url, { maxBytes: 2_000_000, timeoutMs: 15_000, accept: "text/plain", headers: { authorization: `Bearer ${token()}` }, allowRedirectTo: (u) => u.hostname.endsWith("apify.com") });
  return res.status === 200 ? res.body.toString("utf8") : "";
}

type Obj = Record<string, unknown>;
export const data = (v: unknown): Obj => (v && typeof v === "object" && "data" in v && v.data && typeof v.data === "object" ? (v.data as Obj) : {});

/** Run states whose dataset is final (a run stopped by its cost cap is ABORTED but its items are valid). */
export const FINISHED = new Set(["SUCCEEDED", "ABORTED", "TIMED-OUT"]);

/** Items of the last finished run of the task ([] when there is none yet). */
export async function fetchApifyItems(task: string): Promise<unknown[]> {
  const run = data(await call(`${taskPath(task)}/runs/last`, { notFound: "null" }));
  const datasetId = typeof run.defaultDatasetId === "string" ? run.defaultDatasetId : null;
  if (!datasetId || !FINISHED.has(String(run.status))) {
    const items = await call(`${taskPath(task)}/runs/last/dataset/items?status=SUCCEEDED&clean=true&format=json&limit=${MAX_ITEMS_READ}`, { notFound: "null" });
    return Array.isArray(items) ? items : [];
  }
  const items = await call(`${API}/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&limit=${MAX_ITEMS_READ}`, { notFound: "null" });
  return Array.isArray(items) ? items : [];
}

/** A task searches rent or sale; null when nothing in it says so or it cannot be read. */
export async function apifyTaskDeal(task: string, name = ""): Promise<Deal> {
  if (isDirectRobot(task)) return "SALE";
  try {
    return taskDeal(data(await call(taskPath(task))).input, name);
  } catch {
    return taskDeal(null, name);
  }
}

/** Active Apify sources that share the credit: rent tasks never run, so they do not count. */
export async function activeSaleTasks(): Promise<number> {
  const rows = await getDb().select({ url: sources.url, name: sources.name }).from(sources).where(and(eq(sources.adapter, "apify"), eq(sources.status, "ativa")));
  const deals = await Promise.all(rows.map((r) => (r.url ? apifyTaskDeal(r.url, r.name) : null)));
  return deals.filter((d) => d !== "RENTAL").length;
}

/** Input fields the robot declares in its current build; null when they cannot be read. */
async function robotFields(actId: string): Promise<ActorFields | null> {
  if (!actId) return null;
  try {
    return actorFields(data(await call(`${API}/acts/${encodeURIComponent(actId)}/builds/default`)));
  } catch (err) {
    logger.info({ msg: (err as Error).message }, "apify robot schema not available");
    return null;
  }
}

/** Works out today's caps from the account usage and the actor's current price. */
export async function planApifyRun(task: string, now = new Date()): Promise<RunPlan> {
  const base = taskPath(task);
  const [taskInfo, limits, active] = await Promise.all([
    call(base),
    call(`${API}/users/me/limits`),
    activeSaleTasks(),
  ]);
  const actId = String(data(taskInfo).actId ?? "");
  if (!actId) throw new Error("Não foi possível identificar o robô da tarefa no Apify.");
  const actor = data(await call(`${API}/acts/${encodeURIComponent(actId)}`));
  const l = data(limits);
  const cycle = (l.monthlyUsageCycle ?? {}) as Obj;
  const current = (l.current ?? {}) as Obj;
  const caps = (l.limits ?? {}) as Obj;
  // Without the usage there is no safe budget: better no run than one above the free credit.
  if (typeof current.monthlyUsageUsd !== "number") throw new Error("O Apify não informou o uso do mês.");
  const cycleEnd = new Date(String(cycle.endAt ?? ""));
  return planRun({
    pricing: actorPricing(actor.pricingInfos),
    usedUsd: current.monthlyUsageUsd,
    accountLimitUsd: typeof caps.maxMonthlyUsageUsd === "number" ? caps.maxMonthlyUsageUsd : null,
    cycleEnd: Number.isNaN(cycleEnd.getTime()) ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : cycleEnd,
    now,
    activeTasks: active,
  });
}

/**
 * Starts today's run of the task (at most one per day) with the automatic caps. Its results are read
 * by the next collection. Rent tasks never start. Never throws: a failure here must not lose the listings already read.
 */
export async function startDailyApifyRun(task: string, name = "", now = new Date()): Promise<string> {
  try {
    const taskInfo = data(await call(taskPath(task)));
    if (taskDeal(taskInfo.input, name) === "RENTAL") return RENT_TASK;
    const last = data(await call(`${taskPath(task)}/runs/last`, { notFound: "null" }));
    const startedAt = new Date(String(last.startedAt ?? 0)).getTime();
    if (last.status === "RUNNING" || last.status === "READY") return "Execução do Apify ainda em andamento.";
    if (now.getTime() - startedAt < MIN_HOURS_BETWEEN_RUNS * 3_600_000) return "Execução de hoje já iniciada.";
    const plan = await planApifyRun(task, now);
    if (!plan.run) return plan.reason;
    const q = new URLSearchParams({ maxItems: String(plan.maxItems), maxTotalChargeUsd: plan.maxChargeUsd.toFixed(2) });
    if (plan.timeoutSecs) q.set("timeout", String(plan.timeoutSecs));
    if (plan.memoryMbytes) q.set("memory", String(plan.memoryMbytes));
    // The owner's filters go with the run (merged over the task input), so the robot only charges for matching listings.
    const [filters, fields] = await Promise.all([getCollectFilters(), robotFields(String(taskInfo.actId ?? ""))]);
    const request = actorInput(filters, (taskInfo.input ?? {}) as Obj, fields);
    await call(`${taskPath(task)}/runs?${q.toString()}`, { method: "POST", body: request.input });
    const note = `Filtros enviados ao robô: ${request.applied.join(", ")}. Execução iniciada: até ${plan.maxItems} anúncios e US$ ${plan.maxChargeUsd.toFixed(2)} (restam US$ ${plan.budgetLeftUsd.toFixed(2)} para ${plan.runsLeft} execuções no ciclo).`;
    logger.info({ task: apifyTaskId(task), ...plan }, "apify run started");
    return note;
  } catch (err) {
    logger.warn({ msg: (err as Error).message }, "apify run not started");
    return `Execução do Apify não iniciada: ${(err as Error).message}`;
  }
}
