import "server-only";
import { and, eq, inArray, notExists, or, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { favorites, properties, propertyTracking, visits } from "@/db/schema";
import { stageAfterCancel, type Checklist, type Condition, type TrackStage } from "@/domain/tracking";
import { ActionError } from "../actions/run-action";

/** Database rules of the purchase funnel. Input is already validated by the actions. */
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Patch = Partial<Pick<typeof propertyTracking.$inferInsert, "stage" | "rating" | "condition" | "floor" | "note" | "discardReason" | "sentToBrokerAt">>;

const NOT_FOUND = "Imóvel não encontrado.";
const now = () => new Date();

/** Starts following a property ("analise") unless it is followed already. */
export async function ensureTracked(propertyId: number, tx: Tx | ReturnType<typeof getDb> = getDb()): Promise<void> {
  const [p] = await tx.select({ id: properties.id }).from(properties).where(eq(properties.id, propertyId));
  if (!p) throw new ActionError(NOT_FOUND);
  await tx.insert(propertyTracking).values({ propertyId }).onConflictDoNothing();
}

/** Tracked row locked for the transaction, so two clicks cannot interleave their stage changes. */
async function lock(tx: Tx, propertyId: number) {
  await ensureTracked(propertyId, tx);
  const [t] = await tx.select().from(propertyTracking).where(eq(propertyTracking.propertyId, propertyId)).for("update");
  return t!;
}

const patchRow = (tx: Tx, propertyId: number, patch: Patch) =>
  tx.update(propertyTracking).set({ ...patch, updatedAt: now() }).where(eq(propertyTracking.propertyId, propertyId));

export async function patchTracking(propertyId: number, patch: Pick<Patch, "rating" | "condition" | "floor" | "note"> & { condition?: Condition | null }): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lock(tx, propertyId);
    await patchRow(tx, propertyId, patch);
  });
}

async function visitCounts(tx: Tx, propertyId: number): Promise<{ pending: number; done: number }> {
  const [c] = await tx
    .select({ pending: sql<number>`(count(*) filter (where ${visits.status} = 'agendada'))::int`, done: sql<number>`(count(*) filter (where ${visits.status} = 'realizada'))::int` })
    .from(visits)
    .where(eq(visits.propertyId, propertyId));
  return c!;
}

/**
 * Moves a property to a stage by hand. "agendado" needs a pending visit; discarding cancels the
 * pending ones (nobody should be asked "você foi?" about a home already ruled out).
 */
export async function moveStage(propertyId: number, stage: TrackStage, discardReason?: string | null): Promise<{ cancelledVisits: number }> {
  return getDb().transaction(async (tx) => {
    await lock(tx, propertyId);
    let cancelledVisits = 0;
    if (stage === "agendado" && !(await visitCounts(tx, propertyId)).pending) throw new ActionError("Agende uma visita para usar esta etapa.");
    if (stage === "descartado") {
      const rows = await tx.update(visits).set({ status: "cancelada", updatedAt: now() }).where(and(eq(visits.propertyId, propertyId), eq(visits.status, "agendada"))).returning({ id: visits.id });
      cancelledVisits = rows.length;
    }
    await patchRow(tx, propertyId, { stage, discardReason: stage === "descartado" ? (discardReason ?? null) : null });
    return { cancelledVisits };
  });
}

export type VisitInput = { at: Date; brokerName: string | null; brokerPhone: string | null };

export async function addVisit(propertyId: number, v: VisitInput): Promise<{ id: number }> {
  return getDb().transaction(async (tx) => {
    await lock(tx, propertyId);
    const [row] = await tx.insert(visits).values({ propertyId, scheduledAt: v.at, brokerName: v.brokerName, brokerPhone: v.brokerPhone }).returning({ id: visits.id });
    await patchRow(tx, propertyId, { stage: "agendado", discardReason: null });
    return row!;
  });
}

/** Pending visit with its property locked first (same order everywhere, so no deadlocks). */
async function pendingVisit(tx: Tx, visitId: number) {
  const [found] = await tx.select({ propertyId: visits.propertyId }).from(visits).where(eq(visits.id, visitId));
  if (!found) throw new ActionError("Visita não encontrada.");
  const tracking = await lock(tx, found.propertyId);
  const [v] = await tx.select().from(visits).where(eq(visits.id, visitId));
  if (v?.status !== "agendada") throw new ActionError("Esta visita já foi concluída ou cancelada.");
  return { visit: v, stage: tracking.stage as TrackStage };
}

export async function moveVisit(visitId: number, v: VisitInput): Promise<void> {
  await getDb().transaction(async (tx) => {
    const { visit } = await pendingVisit(tx, visitId);
    await tx.update(visits).set({ scheduledAt: v.at, brokerName: v.brokerName, brokerPhone: v.brokerPhone, updatedAt: now() }).where(eq(visits.id, visitId));
    await patchRow(tx, visit.propertyId, { stage: "agendado", discardReason: null });
  });
}

export async function dropVisit(visitId: number): Promise<{ stage: TrackStage }> {
  return getDb().transaction(async (tx) => {
    const { visit, stage } = await pendingVisit(tx, visitId);
    await tx.update(visits).set({ status: "cancelada", updatedAt: now() }).where(eq(visits.id, visitId));
    const next = stageAfterCancel(stage, await visitCounts(tx, visit.propertyId));
    await patchRow(tx, visit.propertyId, { stage: next });
    return { stage: next };
  });
}

/** The visit happened: keeps its report, moves to "visitado" and the visit's rating becomes the property's. */
export async function finishVisit(visitId: number, r: { comment: string | null; rating: number | null; checklist: Checklist | null }): Promise<void> {
  await getDb().transaction(async (tx) => {
    const { visit } = await pendingVisit(tx, visitId);
    await tx.update(visits).set({ status: "realizada", comment: r.comment, rating: r.rating, checklist: r.checklist, updatedAt: now() }).where(eq(visits.id, visitId));
    await patchRow(tx, visit.propertyId, { stage: "visitado", discardReason: null, ...(r.rating != null && { rating: r.rating }) });
  });
}

export async function markSentToBroker(ids: number[]): Promise<number> {
  const rows = await getDb().update(propertyTracking).set({ sentToBrokerAt: now(), updatedAt: now() }).where(inArray(propertyTracking.propertyId, ids)).returning({ id: propertyTracking.propertyId });
  return rows.length;
}

/** Favourites from before the funnel existed enter it as "analise". */
export async function trackAllFavorites(): Promise<number> {
  const res = await getDb().execute(sql`insert into property_tracking (property_id) select distinct property_id from favorites on conflict do nothing`);
  return res.rowCount ?? 0;
}

/**
 * After leaving the last favourite list, stops following a property the owner never worked on
 * (still "analise", nothing written, not imported, no visits). Anything else stays.
 */
export async function untrackIfUntouched(propertyId: number): Promise<void> {
  const db = getDb();
  const t = propertyTracking;
  await db.delete(t).where(and(
    eq(t.propertyId, propertyId), eq(t.stage, "analise"), isNull(t.rating), isNull(t.condition), isNull(t.floor), isNull(t.sentToBrokerAt), isNull(t.folder), or(isNull(t.note), eq(t.note, "")),
    notExists(db.select({ id: visits.id }).from(visits).where(eq(visits.propertyId, propertyId))),
    notExists(db.select({ id: favorites.propertyId }).from(favorites).where(eq(favorites.propertyId, propertyId))),
  ));
}
