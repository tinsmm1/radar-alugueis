import "server-only";
import { parseApifyItems, type ApifyResult } from "@/domain/apify";
import { actorPricing } from "@/domain/apify-budget";
import { basePricing, collectActor, searchedPlace, type CollectActor } from "@/domain/collect-actors";
import { keepListing } from "@/domain/collect-filters";
import { planCollect } from "@/domain/collect-plan";
import { EMPTY_RUN_STATS, EMPTY_STATE, settleRun, targetKey, type CollectRun, type CollectState } from "@/domain/collect-state";
import { adKeyOf } from "@/domain/dedup";
import { regionBairro } from "@/domain/region";
import { normalizeText } from "@/domain/text";
import { hasZapPage, zapName } from "@/domain/zap-names";
import { logger } from "@/lib/logger";
import { getCollectFilters } from "../collect-filters";
import { followedAds } from "../follow/ids";
import { accountCredit, datasetPage, lastRun, runInfo, startRun, taskActor, type RunInfo } from "../sources/apify-api";
import { activeSaleTasks, ApifySkip } from "../sources/apify-client";
import type { SourceRow } from "../sources/registry";
import { activeByBairro, loadState, writeState } from "./collect-store";
import { markMissing } from "./missing";

/** Rows stored at a time: one batch fits well inside a 45 s step, and memory stays flat. */
export const BATCH = 200;
/** Never read more than this from one run (the plan's own caps are lower). */
const MAX_ROWS = 12_000;
/** Time kept to plan and start the next run. */
const PLAN_MS = 12_000;

/** With `wait`, a run in progress is followed for this long and read in the same collection. */
const FOLLOW_MS = 15 * 60_000;
const POLL_MS = 8_000;

type Obj = Record<string, unknown>;
/** Stores one batch; `quiet` skips the "new listing" notifications (first fill of the base). */
export type StoreBatch = (parsed: ApifyResult, quiet: boolean) => Promise<{ created: number; updated: number; priceChanges: number }>;
export type BulkResult = { done: boolean; note: string; stats: CollectRun["stats"]; missing: number };

function neighborhoodOf(raw: Obj): string | null {
  const address = raw.address && typeof raw.address === "object" ? (raw.address as Obj) : {};
  const v = raw.neighborhood ?? raw.neighbourhood ?? address.neighborhood;
  return typeof v === "string" ? v : null;
}

/** Rows by bairro of the plan: from the search that returned each one or, failing that, its address. */
function countPlaces(rows: unknown[], run: CollectRun, bySearch: Map<string, string>): CollectRun["counts"] {
  const counts = { ...run.counts };
  const segment = run.targets[0]?.segment;
  if (!segment) return counts;
  for (const raw of rows) {
    const searched = searchedPlace(raw);
    const bairro = (searched && bySearch.get(searched)) || regionBairro(neighborhoodOf(raw as Obj))?.name;
    if (bairro) counts[targetKey({ bairro, segment })] = (counts[targetKey({ bairro, segment })] ?? 0) + 1;
  }
  return counts;
}

/** Stores the run's dataset from where the last step stopped; `done` is false when time ran out. */
async function readRun(sourceId: number, state: CollectState, info: RunInfo, deadline: number, store: StoreBatch): Promise<{ state: CollectState; done: boolean }> {
  const [filters, followed] = await Promise.all([getCollectFilters(), followedAds()]);
  const bySearch = new Map(filters.bairros.map((b) => [normalizeText(zapName(b)), b]));
  let slowest = 6_000;
  let current = state;
  while (current.run && info.datasetId && current.run.offset < MAX_ROWS) {
    const began = Date.now();
    if (began + slowest * 1.3 > deadline) return { state: current, done: false };
    const run = current.run;
    const rows = await datasetPage(info.datasetId, run.offset, BATCH);
    if (!rows.length) break;
    const parsed = parseApifyItems(rows);
    // A followed home always passes, whatever its price became.
    const listings = parsed.listings.filter((l) => keepListing(l, filters) || followed.has(adKeyOf(l.url) ?? ""));
    const stored = await store({ ...parsed, listings }, run.mode === "abrangente" || (run.mode === "varredura" && Boolean(current.sweep?.seed)));
    const s = run.stats;
    const stats = { fetched: s.fetched + rows.length, created: s.created + stored.created, updated: s.updated + stored.updated, priceChanges: s.priceChanges + stored.priceChanges, skipped: s.skipped + rows.length - listings.length };
    current = { ...current, run: { ...run, offset: run.offset + rows.length, counts: countPlaces(rows, run, bySearch), stats } };
    await writeState(sourceId, current);
    slowest = Math.max(slowest, Date.now() - began);
    if (rows.length < BATCH) break;
  }
  return { state: current, done: true };
}

/** A run the Radar did not register (started by hand, or before this plan): read as news. */
const adopt = (info: RunInfo): CollectRun => ({ id: info.id, mode: "novidades", startedAt: info.startedAt, targets: [], maxItems: MAX_ROWS, maxChargeUsd: 0, onlyNew: false, offset: 0, counts: {}, stats: EMPTY_RUN_STATS, ingested: false });

/** Asks for the run until it ends or the step's time is over; a run older than FOLLOW_MS is left to the next collection. */
async function follow(run: CollectRun, info: RunInfo | null, deadline: number): Promise<{ info: RunInfo | null; waiting: boolean }> {
  const patient = Date.now() - Date.parse(run.startedAt) < FOLLOW_MS;
  let current = info;
  while (patient && current && !current.finished && Date.now() + POLL_MS + PLAN_MS < deadline) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    current = await runInfo(run.id);
  }
  return { info: current, waiting: patient && Boolean(current) && !current!.finished };
}

/** Apify reports the usage with some delay: the run just read counts even when the account does not show it yet. */
function usedSoFar(state: CollectState, reportedUsd: number, cycleStart: Date): number {
  const c = state.credit;
  if (!c || !state.run || new Date(c.cycleStart).getTime() !== cycleStart.getTime()) return reportedUsd;
  return Math.max(reportedUsd, c.usedUsd + (state.run.stats.fetched ? state.run.stats.fetched * c.perItemUsd + c.startFeeUsd : 0));
}

async function planNext(source: SourceRow, state: CollectState, actor: CollectActor, robot: Awaited<ReturnType<typeof taskActor>>, now: Date): Promise<CollectState> {
  const pricing = actorPricing(basePricing(robot.pricingInfos));
  if (pricing.model !== "per_item") return { ...state, note: "O robô não informa preço por resultado: nenhuma execução iniciada." };
  const [account, activeTasks, filters, known] = await Promise.all([accountCredit(now), activeSaleTasks(), getCollectFilters(), activeByBairro(source.id)]);
  const { perItemUsd, startFeeUsd } = pricing;
  const credit = { ...account, usedUsd: usedSoFar(state, account.usedUsd, account.cycleStart) };
  const searched = { ...filters, bairros: filters.bairros.filter(hasZapPage) };
  const plan = planCollect({ actor, state, filters: searched, known, perItemUsd, startFeeUsd, ...credit, now, activeTasks, portalName: zapName });
  const next: CollectState = {
    ...state, sweep: plan.sweep, wide: plan.wide, note: plan.reason,
    credit: { usedUsd: credit.usedUsd, limitUsd: credit.accountLimitUsd, cycleStart: credit.cycleStart.toISOString(), cycleEnd: credit.cycleEnd.toISOString(), perItemUsd, startFeeUsd, activeTasks, actor: `${robot.username}/${robot.name}`, at: now.toISOString() },
  };
  if (!plan.run) return next;
  const id = await startRun(source.url!, plan.input, { maxItems: plan.maxItems, maxTotalChargeUsd: plan.maxTotalChargeUsd });
  logger.info({ source: source.key, mode: plan.mode, maxItems: plan.maxItems, maxChargeUsd: plan.maxTotalChargeUsd }, "apify bulk run started");
  return {
    ...next, dailyAt: plan.mode === "novidades" ? now.toISOString() : state.dailyAt,
    run: { id, mode: plan.mode, startedAt: now.toISOString(), targets: plan.targets, maxItems: plan.maxItems, maxChargeUsd: plan.maxTotalChargeUsd, onlyNew: plan.onlyNew, offset: 0, counts: {}, stats: EMPTY_RUN_STATS, ingested: false },
  };
}

/**
 * One collection of a source whose robot has an adapter: stores the finished run (over as many
 * steps as needed), marks absences after a complete sweep and starts the next run of the plan.
 * With `wait`, the runs it starts are followed and read in the same collection (the scheduled
 * chain); the plan itself ends it: each sweep runs once and the news once a day.
 * Returns null for the other robots, which keep the single daily run.
 */
export async function collectBulk(source: SourceRow, deadline: number, store: StoreBatch, opts: { wait?: boolean } = {}): Promise<BulkResult | null> {
  if (!source.url) return null;
  const now = new Date();
  let robot: Awaited<ReturnType<typeof taskActor>>;
  try {
    robot = await taskActor(source.url);
  } catch (err) {
    if (err instanceof ApifySkip) return null; // no token: the registry records the reason
    throw err;
  }
  const actor = collectActor(robot.username, robot.name);
  if (!actor || robot.rent) return null;
  let state = await loadState(source.id);
  // Another robot: what the previous one covered (or failed to) says nothing about this one.
  const slug = `${robot.username}/${robot.name}`;
  if (state.credit && state.credit.actor !== slug) state = { ...EMPTY_STATE, credit: { ...state.credit, actor: slug } };
  if (!state.run || state.run.ingested) {
    const last = await lastRun(source.url);
    if (last && last.id !== state.run?.id) state = { ...state, run: adopt(last) };
  }
  if (state.run && !state.run.ingested) {
    let info = await runInfo(state.run.id);
    if (opts.wait) {
      const followed = await follow(state.run, info, deadline);
      if (followed.waiting) return { done: false, note: `${source.name}: o robô está buscando os anúncios no ZAP`, stats: EMPTY_RUN_STATS, missing: 0 };
      info = followed.info;
    }
    if (info && !info.finished) return { done: true, note: "Execução do Apify ainda em andamento: será lida na próxima coleta.", stats: EMPTY_RUN_STATS, missing: 0 };
    if (info) {
      const read = await readRun(source.id, state, info, deadline, store);
      state = read.state;
      if (!read.done) return { done: false, note: `${source.name}: ${state.run!.offset} anúncios lidos`, stats: state.run!.stats, missing: 0 };
    }
    state = settleRun(state, { status: info?.status ?? "EXPIRED", items: state.run!.offset, known: await activeByBairro(source.id), now });
    await writeState(source.id, state);
  }
  const marked = await markMissing(source.id, state, now);
  state = marked.state;
  const result = { stats: state.run?.stats ?? EMPTY_RUN_STATS, missing: marked.missing };
  if (Date.now() + PLAN_MS > deadline) return { done: false, note: `${source.name}: execução lida, falta planejar a próxima`, ...result };
  try {
    state = await planNext(source, state, actor, robot, now);
  } catch (err) {
    // The listings already read are safe: the next collection plans again.
    logger.warn({ source: source.key, msg: (err as Error).message }, "apify bulk run not started");
    state = { ...state, note: `Execução do Apify não iniciada: ${(err as Error).message}` };
  }
  await writeState(source.id, state);
  const started = state.run != null && !state.run.ingested;
  return { done: !(opts.wait && started), note: state.note ?? "", ...result };
}
