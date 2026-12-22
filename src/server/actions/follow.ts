"use server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { notifications } from "@/db/schema";
import { isFollowedDrop } from "../follow/queries";
import { parse, runAction } from "./run-action";

/** He opened the home: its drops leave the bell and the card. */
export async function markDropsSeen(propertyId: number) {
  return runAction("markDropsSeen", async () => {
    const id = parse(z.int().positive(), propertyId);
    await getDb().update(notifications).set({ payload: sql`${notifications.payload} || '{"seen": true}'::jsonb` }).where(and(isFollowedDrop, eq(notifications.propertyId, id)));
  }, "/");
}

/** Closes the home page banner for the drops it showed; the bell and the badges stay until he sees them. */
export async function dismissDropBanner(ids: number[]) {
  return runAction("dismissDropBanner", async () => {
    const shown = parse(z.array(z.int().positive()).min(1).max(500), ids);
    await getDb().update(notifications).set({ payload: sql`${notifications.payload} || '{"dismissed": true}'::jsonb` }).where(and(isFollowedDrop, sql`${notifications.id} in (${sql.join(shown.map((i) => sql`${i}`), sql`, `)})`));
  }, "/");
}
