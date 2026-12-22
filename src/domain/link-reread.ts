import { z } from "zod";

/** Daily re-reading of pasted links: when each may be read again and what a new price means. Pure. */
const REFUSES_SERVERS = /(^|\.)(zapimoveis|vivareal|olx)\.com\.br$/i;
/** These portals refuse servers: their prices come from the favourites button and the robot. */
export function refusesServers(url: string): boolean {
  try {
    return REFUSES_SERVERS.test(new URL(url).hostname);
  } catch {
    return true;
  }
}

const readSchema = z.object({
  /** Day of the last attempt and first day of the next one (São Paulo, "YYYY-MM-DD"). */
  last: z.string(), next: z.string(), fails: z.number(), gone: z.number(),
  /** Price the page showed, which may differ from the one the owner typed. */
  page: z.number().nullable(),
  /** A jump too large to trust, waiting for a second reading. */
  doubt: z.number().nullable(),
});
export type LinkRead = z.infer<typeof readSchema>;
const stateSchema = z.object({ kind: z.literal("link-reads"), reads: z.record(z.string(), readSchema) });

export function readLinkState(raw: unknown): Record<string, LinkRead> {
  const res = stateSchema.safeParse(raw);
  return res.success ? res.data.reads : {};
}
export const linkState = (reads: Record<string, LinkRead>) => ({ kind: "link-reads" as const, reads });

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const firstRead = (day: string, page: number | null): LinkRead => ({ last: day, next: addDays(day, 1), fails: 0, gone: 0, page, doubt: null });
export const isDue = (r: LinkRead | undefined, day: string): boolean => !r || (r.next <= day && r.last < day);

const MAX_WAIT_DAYS = 15;
/** Consecutive "not found" readings, on different days, before the ad counts as off the air. */
export const GONE_READS = 2;
const JUMP = 0.4;

export type LinkOutcome = { kind: "preco"; cents: number } | { kind: "sumiu" } | { kind: "falha" };
export type LinkResult = { read: LinkRead; /** New price to store. */ price: number | null; /** The page confirmed the price. */ confirmed: boolean; gone: boolean };

/** `known` is the price stored in the Radar. */
export function applyReading(prev: LinkRead | undefined, outcome: LinkOutcome, known: number | null, day: string): LinkResult {
  const p = prev ?? { ...firstRead(day, null) };
  const nothing = { price: null, confirmed: false, gone: false };
  const wait = (n: number) => addDays(day, Math.min(MAX_WAIT_DAYS, 2 ** n));
  if (outcome.kind === "falha") return { ...nothing, read: { ...p, last: day, fails: p.fails + 1, next: wait(p.fails + 1) } };
  if (outcome.kind === "sumiu") {
    const gone = p.gone + 1;
    return { ...nothing, gone: gone === GONE_READS, read: { ...p, last: day, fails: 0, gone, next: gone < GONE_READS ? addDays(day, 1) : wait(gone) } };
  }
  const { cents } = outcome;
  const ok = (page: number) => ({ last: day, next: addDays(day, 1), fails: 0, gone: 0, page, doubt: null });
  if (cents === known || cents === p.page) return { price: null, confirmed: true, gone: false, read: ok(cents) };
  // Never compared before: the owner may have corrected the price, so this only sets the reference.
  if (p.page == null) return { ...nothing, read: ok(cents) };
  if (Math.abs(cents - p.page) / p.page > JUMP && p.doubt !== cents) return { ...nothing, read: { ...ok(p.page), doubt: cents } };
  return { price: cents, confirmed: true, gone: false, read: ok(cents) };
}
