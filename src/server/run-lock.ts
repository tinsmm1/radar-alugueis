import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";

/** A holder that died (function killed, deploy) frees the lock after this. */
const LEASE_S = 40;
const RENEW_MS = 10_000;

/**
 * At most one collection step at a time (GitHub, Vercel Cron, the admin button): a lease row,
 * renewed while the step runs. Not an advisory lock: behind the transaction pooler of Neon the
 * unlock may reach another connection, leaving the lock held and the chain of steps dead.
 * Returns BUSY when another step is running (distinct from a step that itself returns null).
 */
export const BUSY = Symbol("busy");

export async function withRunLock<T>(kind: "collect", fn: () => Promise<T>): Promise<T | typeof BUSY> {
  const db = getDb();
  const token = randomUUID();
  const until = sql`now() + make_interval(secs => ${LEASE_S})`;
  const { rows } = await db.execute(sql`insert into run_locks (key, token, until) values (${kind}, ${token}, ${until})
    on conflict (key) do update set token = excluded.token, until = excluded.until where run_locks.until < now() returning token`);
  if (!rows.length) return BUSY;
  const beat = setInterval(() => void db.execute(sql`update run_locks set until = ${until} where key = ${kind} and token = ${token}`).catch(() => undefined), RENEW_MS);
  try {
    return await fn();
  } finally {
    clearInterval(beat);
    await db.execute(sql`delete from run_locks where key = ${kind} and token = ${token}`).catch(() => undefined);
  }
}

/** Who holds the lock now; null when it is free. */
export async function lockHolder(kind: "collect"): Promise<string | null> {
  const { rows } = await getDb().execute<{ token: string }>(sql`select token from run_locks where key = ${kind} and until >= now()`);
  return rows[0]?.token ?? null;
}

/**
 * A chained call that found the lock held: "seguir" when its holder ended (or outlived the wait),
 * so this chain goes on; "outra" when another chain took over, so this one can stop.
 */
export async function afterBusy(kind: "collect", waitMs = 40_000, stepMs = 4_000): Promise<"seguir" | "outra"> {
  const first = await lockHolder(kind);
  const end = Date.now() + waitMs;
  while (first && Date.now() < end) {
    await new Promise((r) => setTimeout(r, stepMs));
    const now = await lockHolder(kind);
    if (!now) return "seguir";
    if (now !== first) return "outra";
  }
  return "seguir";
}
