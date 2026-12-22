import { z } from "zod";
import { normalizeText } from "./text";

/**
 * Memory of the bulk collection of one Apify source: the sweep in progress, the last finished one,
 * the robot run being read and the credit seen at the last collection. Stored as JSON with the
 * source; anything unreadable starts from zero (EMPTY_STATE).
 */
const segment = z.enum(["usados", "lancamentos", "todos"]);
const iso = z.string();

const target = z.object({
  bairro: z.string(),
  segment,
  /** Runs that covered this bairro without a conclusive result. */
  attempts: z.number(),
  /** Listings expected, to size the runs. */
  expected: z.number(),
});
export type SweepTarget = z.infer<typeof target>;

const filters = z.object({ vendaMin: z.number().nullable(), vendaMax: z.number().nullable(), areaMin: z.number().nullable(), quartosMin: z.number().nullable(), vagasMin: z.number().nullable(), bairros: z.array(z.string()) });
/** Snapshot of the owner's filters a sweep was started with. */
export type SweepFilters = z.infer<typeof filters>;

const sweep = z.object({
  /** First fill of the base (or of a widened filter): it adds listings and never marks absences. */
  seed: z.boolean(),
  startedAt: iso,
  filters,
  pending: z.array(target),
  done: z.array(z.object({ bairro: z.string(), segment, count: z.number() })),
  failed: z.array(target),
  /** The bairros that failed got their second round. */
  reopened: z.boolean(),
  finishedAt: iso.nullable(),
  /** Every bairro answered: only then the listings not seen count as missing. */
  complete: z.boolean(),
  /** Absences already marked (once per sweep). */
  marked: z.boolean(),
});
export type Sweep = z.infer<typeof sweep>;

const runStats = z.object({ fetched: z.number(), created: z.number(), updated: z.number(), priceChanges: z.number(), skipped: z.number() });
export const EMPTY_RUN_STATS: z.infer<typeof runStats> = { fetched: 0, created: 0, updated: 0, priceChanges: 0, skipped: 0 };

const run = z.object({
  id: z.string(),
  mode: z.enum(["varredura", "abrangente", "novidades"]),
  startedAt: iso,
  targets: z.array(target),
  maxItems: z.number(),
  maxChargeUsd: z.number(),
  onlyNew: z.boolean(),
  /** Dataset rows already stored: the next step continues from here. */
  offset: z.number(),
  counts: z.record(z.string(), z.number()),
  stats: runStats,
  ingested: z.boolean(),
});
export type CollectRun = z.infer<typeof run>;

const credit = z.object({ usedUsd: z.number(), limitUsd: z.number().nullable(), cycleStart: iso, cycleEnd: iso, perItemUsd: z.number(), startFeeUsd: z.number(), activeTasks: z.number(), actor: z.string(), at: iso });
export type CreditSnapshot = z.infer<typeof credit>;

const state = z.object({ v: z.literal(1), sweep: sweep.nullable(), /** Monthly sweep without the parking filter, for ads that do not state it. */ wide: sweep.nullable(), run: run.nullable(), dailyAt: iso.nullable(), /** Price changes brought by daily runs in monitor mode. */ priceNews: z.number(), credit: credit.nullable(), note: z.string().nullable() });
export type CollectState = z.infer<typeof state>;

export const EMPTY_STATE: CollectState = { v: 1, sweep: null, wide: null, run: null, dailyAt: null, priceNews: 0, credit: null, note: null };

export function readCollectState(raw: unknown): CollectState {
  const res = state.safeParse(raw);
  return res.success ? res.data : EMPTY_STATE;
}

/** Price changes the daily monitor must bring before it is trusted to find them all. */
export const PROOF_OF_PRICES = 3;
export const pricesProven = (s: CollectState) => s.priceNews >= PROOF_OF_PRICES;

/** Rounds a bairro may go without a conclusive answer before the sweep gives up on it. */
export const MAX_ATTEMPTS = 3;
/** A base with this many listings of a bairro makes an empty answer suspicious. */
export const SUSPICIOUS_EMPTY = 5;

export const targetKey = (t: { bairro: string; segment: string }) => `${t.segment}|${normalizeText(t.bairro)}`;

export type RunOutcome = {
  /** Final state reported by Apify. */
  status: string;
  /** Rows of the dataset. */
  items: number;
  /** Active listings of the base by bairro, to doubt empty answers. */
  known: Record<string, number>;
  now: Date;
};

/** Marks the run as read and moves its bairros to done, back to pending or to failed. */
export function settleRun(s: CollectState, o: RunOutcome): CollectState {
  const r = s.run;
  if (!r) return s;
  const next: CollectState = { ...s, run: { ...r, ingested: true }, priceNews: s.priceNews + (r.mode === "novidades" && r.onlyNew ? r.stats.priceChanges : 0) };
  const slot = r.mode === "varredura" ? "sweep" : "wide";
  const open = s[slot];
  if (r.mode === "novidades" || !open || open.finishedAt) return next;
  const w: Sweep = { ...open, pending: [...open.pending], done: [...open.done], failed: [...open.failed] };
  const truncated = o.items >= r.maxItems;
  // Zero rows is an answer only when the robot was asked for news alone in a repeated round.
  const emptyOk = r.onlyNew && r.targets.every((t) => t.attempts > 0);
  const answered = o.status === "SUCCEEDED" && !truncated && (o.items > 0 || emptyOk);
  const covered = new Set(r.targets.map(targetKey));
  w.pending = w.pending.filter((t) => !covered.has(targetKey(t)));
  const wanted = new Set(open.pending.map(targetKey));
  for (const t of r.targets) {
    if (!wanted.has(targetKey(t))) continue; // removed from the filters meanwhile
    const count = r.counts[targetKey(t)] ?? 0;
    const doubtful = count === 0 && !r.onlyNew && t.segment !== "lancamentos" && (o.known[t.bairro] ?? 0) >= SUSPICIOUS_EMPTY;
    if (answered && !doubtful) {
      w.done.push({ bairro: t.bairro, segment: t.segment, count });
      continue;
    }
    const again = { ...t, attempts: t.attempts + 1, expected: truncated ? Math.max(t.expected * 2, count) : t.expected };
    if (again.attempts >= MAX_ATTEMPTS) w.failed.push(again);
    else w.pending.push(again);
  }
  if (!w.pending.length) {
    w.finishedAt = o.now.toISOString();
    w.complete = w.failed.length === 0;
  }
  return { ...next, [slot]: w };
}

/** Whether the listings not seen since the sweep began may be marked as missing. */
export const mayMarkMissing = (w: Sweep | null): w is Sweep => Boolean(w && w.finishedAt && w.complete && !w.seed && !w.marked);
