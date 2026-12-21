import { describe, expect, it } from "vitest";
import { collectActor } from "./collect-actors";
import { DAILY_FLOOR, planCollect, previewPlan, type CollectPlan, type PlanContext } from "./collect-plan";
import { EMPTY_RUN_STATS, EMPTY_STATE, mayMarkMissing, readCollectState, settleRun, targetKey, type CollectState } from "./collect-state";

const omkar = collectActor("omkar-cloud", "zap-imoveis-scraper")!;
const dadocerto = collectActor("dadocerto", "zap-imoveis-scraper")!;
const ninja = collectActor("ninja.dev", "zap-imoveis-scraper")!;
const bairros = Array.from({ length: 34 }, (_, i) => `Bairro ${i + 1}`);
/** About 1,080 listings with the owner's filters, 186 in the largest bairro. */
const known = Object.fromEntries(bairros.map((b, i) => [b, i === 0 ? 186 : 27]));
const filters = { vendaMin: 450_000, vendaMax: 700_000, areaMin: 70, quartosMin: 2, vagasMin: 2, bairros };
const at = (day: number, hour = 9) => new Date(Date.UTC(2027, 0, day, hour));
const base: PlanContext = { actor: omkar, state: EMPTY_STATE, filters, perItemUsd: 0.0004, startFeeUsd: 0, usedUsd: 0, accountLimitUsd: 5, cycleStart: at(1, 0), cycleEnd: at(31, 0), now: at(1), activeTasks: 1, known };
const costly: PlanContext = { ...base, actor: dadocerto, perItemUsd: 0.0014, startFeeUsd: 0.005 };

type Started = Extract<CollectPlan, { run: true }>;
const started = (p: CollectPlan): Started => {
  if (!p.run) throw new Error(p.reason);
  return p;
};

/** Registers the run of a plan, as the server does. */
function start(s: CollectState, p: Started, now: Date): CollectState {
  return {
    ...s, sweep: p.sweep, wide: p.wide, dailyAt: p.mode === "novidades" ? now.toISOString() : s.dailyAt,
    run: { id: "r", mode: p.mode, startedAt: now.toISOString(), targets: p.targets, maxItems: p.maxItems, maxChargeUsd: p.maxTotalChargeUsd, onlyNew: p.onlyNew, offset: 0, counts: Object.fromEntries(p.targets.map((t) => [targetKey(t), t.segment === "lancamentos" ? 2 : known[t.bairro]])), stats: EMPTY_RUN_STATS, ingested: false },
  };
}

/** A whole month, two collections a day; `daily` new listings a day, `size` times the known volume in the sweeps. */
function month(ctx: PlanContext, daily: number, days = 30, size = 1) {
  let state = ctx.state;
  let used = ctx.usedUsd;
  const log: Array<{ day: number; mode: string; items: number }> = [];
  for (let day = 1; day <= days; day++) {
    for (const hour of [9, 21]) {
      const now = at(day, hour);
      const p = planCollect({ ...ctx, state, usedUsd: used, now });
      if (!p.run) continue;
      const items = p.mode === "novidades" ? Math.min(daily, p.maxItems) : Math.min(p.maxItems, p.targets.reduce((a, t) => a + size * (t.segment === "lancamentos" ? 2 : known[t.bairro]), 0));
      const cost = items * ctx.perItemUsd + ctx.startFeeUsd;
      expect(cost).toBeLessThanOrEqual(p.maxTotalChargeUsd + 1e-9);
      used += cost;
      state = settleRun(start(state, p, now), { status: "SUCCEEDED", items, known, now });
      log.push({ day, mode: p.mode, items });
    }
  }
  return { state, used, log };
}

describe("planCollect", () => {
  it("begins with the sweep of the region, in one run, charging only what was not delivered", () => {
    const p = started(planCollect(base));
    expect(p).toMatchObject({ mode: "varredura", onlyNew: true });
    expect(p.targets).toHaveLength(34);
    expect(p.targets.every((t) => t.segment === "usados")).toBe(true);
    expect(p.input).toMatchObject({ onlyNewListings: true, minParking: 2, minPrice: 450_000 });
    expect(p.maxTotalChargeUsd).toBeLessThan(4.5);
    expect(p.reason).toContain("Primeira varredura da região");
  });

  it("a month at US$ 0.40 per 1,000: with the monitor proven, a sweep every 10 days, one without the parking filter and news on the other days", () => {
    const { used, log, state } = month({ ...base, state: { ...EMPTY_STATE, priceNews: 5 } }, 60);
    expect(used).toBeLessThanOrEqual(4.5);
    expect(log.filter((l) => l.mode === "varredura").reduce((a, l) => a + l.items, 0)).toBeGreaterThan(3 * 1_070);
    expect(log.filter((l) => l.mode === "novidades").length).toBeGreaterThanOrEqual(24);
    expect(state.sweep).toMatchObject({ complete: true, seed: false });
    expect(state.wide).toMatchObject({ complete: true, seed: true });
  });

  it("until the monitor brings price changes, the spare credit pays for a full sweep every 3 to 5 days", () => {
    const { used, log } = month(base, 40);
    const full = log.filter((l) => l.mode === "varredura" && l.items > 1_000).map((l) => l.day);
    expect(used).toBeLessThanOrEqual(4.5);
    expect(full.length).toBeGreaterThanOrEqual(7);
    expect(Math.max(...full.slice(1).map((d, i) => d - full[i]))).toBeLessThanOrEqual(5);
    // Every day has a sweep or a daily run.
    expect(new Set(log.map((l) => l.day)).size).toBe(30);
  });

  it("never goes above 90% of the credit, even with every run at its cap", () => {
    for (const ctx of [base, costly, { ...base, usedUsd: 3 }, { ...base, actor: ninja, perItemUsd: 0.001 }]) {
      for (const size of [1, 100]) expect(month(ctx, 100_000, 30, size).used).toBeLessThanOrEqual(4.5 + 1e-9);
    }
  });

  it("keeps the daily floor when the sweep does not fit, and resumes it in the next cycle", () => {
    const large = Object.fromEntries(bairros.map((b) => [b, 90]));
    const first = month({ ...costly, known: large }, 60, 30, 2.4);
    expect(first.state.sweep?.finishedAt).toBeNull();
    const done = first.state.sweep!.done.length;
    expect(done).toBeGreaterThan(5);
    const last = first.log.filter((l) => l.mode === "novidades").pop()!;
    expect(last.day).toBeGreaterThanOrEqual(29);
    expect(last.items).toBeGreaterThanOrEqual(DAILY_FLOOR - 1);
    const next = started(planCollect({ ...costly, known: large, state: first.state, cycleStart: at(31, 0), cycleEnd: at(61, 0), now: at(31) }));
    expect(next.reason).toContain("Continuação da varredura");
    expect(next.sweep!.done).toHaveLength(done);
  });

  it("news once a day, for every bairro, rotated", () => {
    const seeded = { ...month(base, 60, 6).state, dailyAt: null };
    const a = started(planCollect({ ...base, state: seeded, usedUsd: 1.5, now: at(7) }));
    const b = started(planCollect({ ...base, state: seeded, usedUsd: 1.5, now: at(8) }));
    expect(a.mode).toBe("novidades");
    expect(a.input.locations).toHaveLength(34);
    expect((a.input.locations as string[])[0]).not.toBe((b.input.locations as string[])[0]);
    expect(a.maxItems).toBeGreaterThanOrEqual(60);
    expect(planCollect({ ...base, state: { ...seeded, dailyAt: at(7).toISOString() }, usedUsd: 1.5, now: at(7, 21) })).toMatchObject({ run: false });
  });

  it("stops when the credit is over", () => {
    expect(planCollect({ ...base, usedUsd: 4.6 })).toMatchObject({ run: false, reason: expect.stringContaining("próximo ciclo") });
  });

  it("a new cycle starts a full sweep that can mark absences", () => {
    const { state } = month(base, 60);
    const old = { ...state, dailyAt: at(30, 21).toISOString(), sweep: { ...state.sweep!, startedAt: at(20).toISOString(), finishedAt: at(22).toISOString() } };
    const p = started(planCollect({ ...base, state: old, cycleStart: at(31, 0), cycleEnd: at(61, 0), now: at(31) }));
    expect(p).toMatchObject({ mode: "varredura", onlyNew: false, sweep: { seed: false } });
    expect(p.reason).toContain("início do ciclo");
  });

  it("filters: an added bairro is swept alone, new limits sweep again without marking absences", () => {
    const { state } = month(base, 60, 6);
    const added = started(planCollect({ ...base, state, filters: { ...filters, bairros: [...bairros, "Novo"] }, now: at(7) }));
    expect([...new Set(added.targets.map((t) => t.bairro))]).toEqual(["Novo"]);
    const wider = started(planCollect({ ...base, state, filters: { ...filters, vendaMax: 800_000 }, now: at(7) }));
    expect(wider.sweep).toMatchObject({ seed: true });
    expect(wider.reason).toContain("Limites da busca mudaram");
  });

  it("the search without the parking filter only runs with money left after the cycle's sweeps", () => {
    let { state } = month(base, 60, 3);
    state = { ...state, wide: null, priceNews: 5 };
    const p = started(planCollect({ ...base, state, usedUsd: 0.7, now: at(4) }));
    expect(p).toMatchObject({ mode: "abrangente", onlyNew: true });
    expect(p.input).not.toHaveProperty("minParking");
    expect(started(planCollect({ ...base, state, usedUsd: 3, now: at(4) })).mode).toBe("novidades");
  });

  it("a robot without the parking filter is sized for what the import drops", () => {
    expect(started(planCollect({ ...base, actor: ninja, perItemUsd: 0.001 })).targets.find((t) => t.bairro === "Bairro 2")?.expected).toBe(54);
  });

  it("uses the portal's spelling in the request only", () => {
    const p = started(planCollect({ ...base, portalName: (b) => (b === "Bairro 1" ? "Bairro Um" : b) }));
    expect(p.input.locations).toContain("Bairro Um, Belo Horizonte");
    expect(p.targets.map((t) => t.bairro)).toContain("Bairro 1");
  });
});

describe("settleRun", () => {
  const p = started(planCollect(base));
  const s = start(EMPTY_STATE, p, at(1));
  it("a run cut by its cap, failed or empty leaves its bairros pending, in smaller lots", () => {
    for (const o of [{ status: "SUCCEEDED", items: p.maxItems }, { status: "FAILED", items: 100 }, { status: "SUCCEEDED", items: 0 }]) {
      const w = settleRun(s, { ...o, known, now: at(1) }).sweep!;
      expect(w.done).toHaveLength(0);
      expect(w.pending).toHaveLength(68);
      expect(w.finishedAt).toBeNull();
    }
    const again = settleRun(s, { status: "FAILED", items: 0, known, now: at(1) });
    const only = { ...again, sweep: { ...again.sweep!, pending: again.sweep!.pending.filter((t) => t.attempts === 1) } };
    expect(started(planCollect({ ...base, state: only })).targets.length).toBeLessThanOrEqual(30);
  });

  it("an empty bairro that has listings in the base is asked again and never completes the sweep", () => {
    const only = [p.targets[0]];
    let state: CollectState = { ...s, sweep: { ...s.sweep!, seed: false, pending: only }, run: { ...s.run!, onlyNew: false, targets: only, counts: {} } };
    for (let i = 0; i < 3; i++) {
      state = settleRun(state, { status: "SUCCEEDED", items: 3, known, now: at(1) });
      if (state.sweep!.pending[0]) state = { ...state, run: { ...state.run!, targets: state.sweep!.pending } };
    }
    expect(state.sweep).toMatchObject({ complete: false, finishedAt: expect.any(String) });
    expect(mayMarkMissing(state.sweep)).toBe(false);
    expect(started(planCollect({ ...base, state: { ...state, dailyAt: at(5).toISOString() }, now: at(5) })).sweep).toMatchObject({ reopened: true });
  });

  it("only a complete sweep that is not the first one marks absences", () => {
    const w = { ...s.sweep!, seed: false, finishedAt: at(2).toISOString(), complete: true };
    expect(mayMarkMissing(w)).toBe(true);
    for (const off of [{ seed: true }, { complete: false }, { marked: true }, { finishedAt: null }]) expect(mayMarkMissing({ ...w, ...off })).toBe(false);
    expect(mayMarkMissing(null)).toBe(false);
  });
});

it("state and preview survive bad JSON and the turn of the cycle", () => {
  expect(readCollectState({ v: 9 })).toEqual(EMPTY_STATE);
  expect(readCollectState(JSON.parse(JSON.stringify(EMPTY_STATE)))).toEqual(EMPTY_STATE);
  expect(previewPlan(EMPTY_STATE, filters, known, at(1))).toBeNull();
  const credit = { usedUsd: 4.5, limitUsd: 5, cycleStart: at(1).toISOString(), cycleEnd: at(31).toISOString(), perItemUsd: 0.0004, startFeeUsd: 0, activeTasks: 1, actor: "omkar-cloud/zap-imoveis-scraper", at: at(30).toISOString() };
  expect(previewPlan({ ...EMPTY_STATE, credit }, filters, known, at(30))).toMatchObject({ run: false });
  expect(previewPlan({ ...EMPTY_STATE, credit }, filters, known, at(31, 21))).toMatchObject({ run: true, mode: "varredura" });
});
