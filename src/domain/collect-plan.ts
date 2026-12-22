import { FREE_CREDIT_USD, MIN_ITEMS, RESERVE } from "./apify-budget";
import { collectActor, type ActorJob, type CollectActor, type Segment } from "./collect-actors";
import { pricesProven, targetKey, type CollectState, type Sweep, type SweepFilters, type SweepTarget } from "./collect-state";

/**
 * Two-mode plan of the bulk collection, sized to the monthly free credit:
 * - "varredura": every listing of the region that matches the filters, in lots of bairros, at the
 *   start of the billing cycle and again while the credit allows: every SWEEP_EVERY_DAYS once the
 *   daily monitor has proved that it brings price changes, as often as affordable before. Later
 *   sweeps are the ones that find removals (and price changes, with robots that do not track them);
 * - "abrangente": once a cycle, only with credit left over, the same search without the parking
 *   filter, because the robot leaves out the ads that do not state their parking spaces;
 * - "novidades": once a day, what is new.
 * Pure maths, values in US dollars. The spend never goes above (1 - RESERVE) of the free credit,
 * counting everything the account already used.
 */
export const SWEEP_EVERY_DAYS = 10;
export const SWEEP_MIN_DAYS = 2;
export const SWEEP_MAX_DAYS = 30;
/** A cycle that begins right after a sweep waits this long for its own. */
export const MIN_DAYS_BETWEEN_SWEEPS = 5;
/** A sweep left open longer than this starts again. */
export const SWEEP_STALE_DAYS = 45;
/** The bairros that did not answer get a second round after this. */
export const REOPEN_AFTER_DAYS = 3;
export const HOURS_BETWEEN_DAILY = 20;
/** Results per day always kept out of the sweeps' reach. */
export const DAILY_FLOOR = 30;
export const DAILY_MAX = 400;
/** One run covers the whole region; the lots shrink only after a run cut short. */
export const LOT_ITEMS = 3_000;
export const LOT_BAIRROS = 60;
/** Listings expected in a bairro never swept (1,079 in 42 bairros with the owner's filters, Dec 2026). */
export const EXPECTED_PER_BAIRRO = 26;
/** Share of the listings that pass the parking filter: sizes the searches made without it. */
export const PARKING_SHARE = 0.5;
const EXPECTED_DEVELOPMENTS = 2;
const HEADROOM = 1.05;
const DAY = 86_400_000;

export type PlanContext = {
  actor: CollectActor;
  state: CollectState;
  filters: SweepFilters;
  perItemUsd: number;
  startFeeUsd: number;
  usedUsd: number;
  accountLimitUsd: number | null;
  cycleStart: Date;
  cycleEnd: Date;
  now: Date;
  activeTasks: number;
  /** Active listings of the base by bairro. */
  known: Record<string, number>;
  /** Portal spelling of a bairro, when it differs from the region's. */
  portalName?: (bairro: string) => string;
};

export type CollectPlan =
  | { run: true; mode: "varredura" | "abrangente" | "novidades"; input: Record<string, unknown>; targets: SweepTarget[]; onlyNew: boolean; maxItems: number; maxTotalChargeUsd: number; reason: string; sweep: Sweep | null; wide: Sweep | null }
  | { run: false; reason: string; sweep: Sweep | null; wide: Sweep | null };

const days = (from: string | Date, to: Date) => (to.getTime() - new Date(from).getTime()) / DAY;
const usd = (v: number) => `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const int = (v: number) => Math.round(v).toLocaleString("pt-BR");
const sum = (ts: SweepTarget[]) => ts.reduce((a, t) => a + t.expected, 0);

const sameLimits = (a: SweepFilters, b: SweepFilters) => a.vendaMin === b.vendaMin && a.vendaMax === b.vendaMax && a.areaMin === b.areaMin && a.quartosMin === b.quartosMin && a.vagasMin === b.vagasMin;

function targetsOf(bairros: string[], ctx: PlanContext, wide = false): SweepTarget[] {
  // The base only has listings that passed every filter; a search without the parking one returns more.
  const unfiltered = Boolean(ctx.filters.vagasMin) && (wide || !ctx.actor.filtersParking) ? 1 / PARKING_SHARE : 1;
  const last = new Map(((wide ? ctx.state.wide : ctx.state.sweep)?.done ?? []).map((d) => [targetKey(d), d.count]));
  const one = (bairro: string, segment: Segment): SweepTarget => {
    const base = segment === "lancamentos" ? 0 : (ctx.known[bairro] ?? 0) * unfiltered;
    const before = last.get(targetKey({ bairro, segment }));
    // The wide sweep is charged only for what was never delivered: its own last count is the guide.
    const seen = before == null ? undefined : wide ? Math.max(1, before) : Math.max(1, before, base);
    return { bairro, segment, attempts: 0, expected: Math.ceil(seen ?? (segment === "lancamentos" ? EXPECTED_DEVELOPMENTS : base || EXPECTED_PER_BAIRRO * unfiltered)) };
  };
  return (wide ? ctx.actor.segments.slice(0, 1) : ctx.actor.segments).flatMap((s) => bairros.map((b) => one(b, s)));
}

function newSweep(seed: boolean, bairros: string[], ctx: PlanContext, wide = false): Sweep {
  return { seed, startedAt: ctx.now.toISOString(), filters: ctx.filters, pending: targetsOf(bairros, ctx, wide), done: [], failed: [], reopened: false, finishedAt: null, complete: false, marked: false };
}

/** An open sweep follows changes in the list of bairros without losing what it already covered. */
function rebase(w: Sweep, ctx: PlanContext): Sweep {
  const wanted = new Set(ctx.filters.bairros);
  const had = new Set(w.filters.bairros);
  const added = ctx.filters.bairros.filter((b) => !had.has(b));
  if (!added.length && had.size === wanted.size) return w;
  const keep = <T extends { bairro: string }>(l: T[]) => l.filter((t) => wanted.has(t.bairro));
  return { ...w, filters: ctx.filters, pending: [...keep(w.pending), ...targetsOf(added, ctx)], done: keep(w.done), failed: keep(w.failed) };
}

type Due = { sweep: Sweep; isNew: boolean; why: string };

/** The sweep to work on now, or null when none is due. */
function dueSweep(ctx: PlanContext, every: number): Due | null {
  const { state, filters, now } = ctx;
  const w = state.sweep;
  if (!w) return { sweep: newSweep(true, filters.bairros, ctx), isNew: true, why: "Primeira varredura da região" };
  if (!sameLimits(w.filters, filters)) return { sweep: newSweep(true, filters.bairros, ctx), isNew: true, why: "Limites da busca mudaram: nova varredura" };
  if (!w.finishedAt) {
    if (days(w.startedAt, now) > SWEEP_STALE_DAYS) return { sweep: newSweep(w.seed, filters.bairros, ctx), isNew: true, why: "Varredura antiga refeita" };
    const open = rebase(w, ctx);
    return open.pending.length ? { sweep: open, isNew: false, why: open.done.length ? "Continuação da varredura" : "Varredura da região" } : null;
  }
  const added = filters.bairros.filter((b) => !w.filters.bairros.includes(b));
  if (added.length) return { sweep: newSweep(true, added, ctx), isNew: true, why: "Varredura dos bairros incluídos nos filtros" };
  const age = days(w.finishedAt, now);
  if (w.failed.length && !w.reopened && age >= REOPEN_AFTER_DAYS) {
    return { sweep: { ...w, pending: w.failed.map((t) => ({ ...t, attempts: 0 })), failed: [], reopened: true, finishedAt: null }, isNew: false, why: "Nova tentativa nos bairros que não responderam" };
  }
  const newCycle = new Date(w.finishedAt) < ctx.cycleStart && age >= Math.min(every, MIN_DAYS_BETWEEN_SWEEPS);
  if (newCycle) return { sweep: newSweep(false, filters.bairros, ctx), isNew: true, why: "Varredura do início do ciclo" };
  if (age >= every) return { sweep: newSweep(false, filters.bairros, ctx), isNew: true, why: "Varredura de revisão, para achar baixas de preço e anúncios retirados" };
  return null;
}

/** The search without the parking filter: once per cycle, after the cycle's own sweep. */
function dueWide(ctx: PlanContext): Due | null {
  const { state, filters, actor, cycleStart, now } = ctx;
  if (!filters.vagasMin || !actor.filtersParking || !actor.memory || !state.sweep?.finishedAt) return null;
  const w = state.wide;
  const why = "Varredura sem o filtro de vagas, para achar anúncios que não informam as vagas";
  if (w && sameLimits(w.filters, filters)) {
    if (!w.finishedAt && days(w.startedAt, now) <= SWEEP_STALE_DAYS) {
      const open = rebase(w, ctx);
      return open.pending.length ? { sweep: open, isNew: false, why } : null;
    }
    if (w.finishedAt && new Date(w.finishedAt) >= cycleStart) return null;
  }
  return { sweep: newSweep(true, filters.bairros, ctx, true), isNew: true, why };
}

/** Next lot: bairros of one segment that fit the money, smaller after inconclusive rounds. */
function nextLot(pending: SweepTarget[], maxItems: number): SweepTarget[] {
  const [first] = pending;
  const size = Math.max(1, Math.floor(LOT_BAIRROS / 2 ** first.attempts));
  const room = Math.min(maxItems, Math.max(LOT_ITEMS, first.expected * HEADROOM));
  const lot: SweepTarget[] = [];
  for (const t of pending) {
    if (lot.length >= size) break;
    if (t.segment !== first.segment || t.attempts !== first.attempts) continue;
    if (sum([...lot, t]) * HEADROOM > room) continue;
    lot.push(t);
  }
  return lot;
}

export function planCollect(ctx: PlanContext): CollectPlan {
  const { actor, perItemUsd: price, startFeeUsd: fee, now, filters } = ctx;
  const credit = Math.min(FREE_CREDIT_USD, ctx.accountLimitUsd ?? FREE_CREDIT_USD);
  const left = (credit * (1 - RESERVE) - Math.max(0, ctx.usedUsd)) / Math.max(1, ctx.activeTasks);
  const daysLeft = Math.max(1, Math.ceil(days(now, ctx.cycleEnd)));
  const itemsFor = (money: number) => Math.floor((money - fee) / price + 1e-9);
  const cap = (items: number) => Math.min(left, Math.ceil((items * price + fee) * 10_000 - 1e-6) / 10_000);
  const portal = ctx.portalName ?? ((b: string) => b);
  const input = (job: Omit<ActorJob, "filters" | "places"> & { bairros: string[] }, wide = false) => actor.input({ places: job.bairros.map(portal), segment: job.segment, maxItems: job.maxItems, onlyNew: job.onlyNew, filters: wide ? { ...filters, vagasMin: null } : filters });

  const kept = { sweep: ctx.state.sweep, wide: ctx.state.wide };
  if (itemsFor(left) < MIN_ITEMS) return { run: false, reason: "Crédito grátis do mês já usado: a coleta volta no próximo ciclo.", ...kept };

  // Money the sweeps may use: all but the daily floor until the end of the cycle.
  const sweepUsd = left - daysLeft * (DAILY_FLOOR * price + fee);
  const fullUsd = (targets: SweepTarget[]) => sum(targets) * HEADROOM * price + fee * Math.ceil(targets.length / LOT_BAIRROS + 1);
  const lotRun = (due: Due, mode: "varredura" | "abrangente", money: number): CollectPlan | null => {
    const lot = nextLot(due.sweep.pending, itemsFor(money));
    if (!lot.length) return null;
    const expected = sum(lot);
    const maxItems = Math.min(itemsFor(money), Math.max(500, expected * 3));
    const onlyNew = due.sweep.seed && actor.memory;
    const { done, pending, failed } = due.sweep;
    return {
      run: true, mode, targets: lot, onlyNew, maxItems, maxTotalChargeUsd: cap(maxItems), ...kept, [mode === "varredura" ? "sweep" : "wide"]: due.sweep,
      input: input({ bairros: lot.map((t) => t.bairro), segment: lot[0].segment, maxItems, onlyNew }, mode === "abrangente"),
      reason: `${due.why}: ${lot.length} bairro(s) neste lote${lot[0].segment === "lancamentos" ? ", só lançamentos" : ""}, ${done.length} de ${pending.length + done.length + failed.length} etapas já feitas. Cerca de ${int(expected)} anúncios (${usd(expected * price + fee)}), com teto de ${usd(cap(maxItems))}.`,
    };
  };

  // Until the monitor mode proves that it reports price changes, the spare credit goes to closer sweeps.
  const cycleSweep = fullUsd(targetsOf(filters.bairros, ctx));
  const affordable = Math.max(0, Math.floor(sweepUsd / cycleSweep));
  const pace = sweepUsd > 0 ? Math.ceil((daysLeft * cycleSweep) / sweepUsd) : SWEEP_MAX_DAYS;
  const every = Math.min(SWEEP_MAX_DAYS, Math.max(actor.tracksPrices && pricesProven(ctx.state) ? SWEEP_EVERY_DAYS : SWEEP_MIN_DAYS, pace));
  const due = dueSweep(ctx, every);
  // A sweep brings the news of its day too.
  const covered = [ctx.state.dailyAt, ctx.state.sweep?.startedAt].filter((d): d is string => Boolean(d));
  const dailyDue = covered.every((d) => days(d, now) * 24 >= HOURS_BETWEEN_DAILY);
  let waiting = "";
  if (due) {
    // With a robot that reports price changes daily, a later sweep only helps when it is complete;
    // with the others, half of the region already refreshes prices.
    const worthIt = !due.isNew || due.sweep.seed || fullUsd(due.sweep.pending) * (actor.tracksPrices ? 1 : 0.5) <= sweepUsd;
    const plan = worthIt ? lotRun(due, "varredura", sweepUsd) : null;
    if (plan) return plan;
    waiting = worthIt ? " A varredura continua quando houver crédito." : " A próxima varredura completa espera o próximo ciclo, por falta de crédito neste.";
  }

  // Money of the sweeps still to come in this cycle; the rest is spread over the days.
  const finished = ctx.state.sweep?.finishedAt;
  const upcoming = due || !finished ? 0 : Math.max(0, Math.ceil((days(finished, ctx.cycleEnd) - every) / every));
  const reserved = actor.tracksPrices ? Math.min(upcoming, affordable) * cycleSweep : Math.min(upcoming * cycleSweep, Math.max(0, sweepUsd));

  const wide = due ? null : dueWide(ctx);
  if (wide && fullUsd(wide.sweep.pending) <= sweepUsd - reserved) {
    const plan = lotRun(wide, "abrangente", sweepUsd - reserved);
    if (plan) return plan;
  }

  const open = { ...kept, sweep: due && !due.isNew && !due.sweep.reopened ? due.sweep : kept.sweep };
  if (!dailyDue) return { run: false, reason: `Os anúncios de hoje já foram buscados.${waiting}`, ...open };
  const maxItems = Math.min(DAILY_MAX, itemsFor((left - reserved) / daysLeft));
  if (maxItems < MIN_ITEMS) return { run: false, reason: `Crédito restante pequeno demais para as novidades de hoje.${waiting}`, ...open };
  // Rotated every day: when the cap cuts a run short, the bairros left out change.
  const shift = Math.floor(now.getTime() / DAY) % filters.bairros.length;
  const bairros = [...filters.bairros.slice(shift), ...filters.bairros.slice(0, shift)];
  return {
    run: true, mode: "novidades", targets: [], onlyNew: actor.memory, maxItems, maxTotalChargeUsd: cap(maxItems), ...open,
    input: input({ bairros, segment: actor.segments[0], maxItems, onlyNew: actor.memory }),
    reason: `Novidades do dia: até ${int(maxItems)} anúncios ${actor.memory ? "ainda não vistos" : "mais recentes"}${actor.memory && actor.tracksPrices ? " ou com preço alterado" : ""}, com teto de ${usd(cap(maxItems))}.${reserved ? ` Reservados ${usd(reserved)} para as próximas varreduras do ciclo.` : ""}${waiting}`,
  };
}

/** What the next collection will do, from the credit seen at the last one (no network). */
export function previewPlan(state: CollectState, filters: SweepFilters, known: Record<string, number>, at: Date): CollectPlan | null {
  const c = state.credit;
  const actor = c ? collectActor(...(c.actor.split("/") as [string, string])) : null;
  if (!c || !actor) return null;
  const ended = new Date(c.cycleEnd) <= at;
  const cycleStart = new Date(ended ? c.cycleEnd : c.cycleStart);
  const cycleEnd = ended ? new Date(cycleStart.getTime() + 30 * DAY) : new Date(c.cycleEnd);
  return planCollect({ actor, state, filters, known, perItemUsd: c.perItemUsd, startFeeUsd: c.startFeeUsd, usedUsd: ended ? 0 : c.usedUsd, accountLimitUsd: c.limitUsd, cycleStart, cycleEnd, now: at, activeTasks: c.activeTasks });
}
