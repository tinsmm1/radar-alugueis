import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { linkState, readLinkState, type LinkRead } from "@/domain/link-reread";

/** Reading state of the pasted links, kept on their source row (like the favourites sync). */
export async function linkReads(): Promise<Record<string, LinkRead>> {
  const [row] = await getDb().select({ state: sources.assessment }).from(sources).where(eq(sources.key, "link"));
  return readLinkState(row?.state);
}

export async function rememberRead(externalId: string, read: LinkRead): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [row] = await tx.select({ id: sources.id, state: sources.assessment }).from(sources).where(eq(sources.key, "link")).for("update");
    if (row) await tx.update(sources).set({ assessment: linkState({ ...readLinkState(row.state), [externalId]: read }) }).where(eq(sources.id, row.id));
  });
}
