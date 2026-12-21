import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db";

/**
 * Two properties turned out to be the same home: the funnel follows the listings. The most
 * recently touched stage wins, empty fields are filled from the other row, and visits move only
 * when the old property is left with no listing.
 */
export async function mergeTracking(old: number, target: number): Promise<void> {
  const db = getDb();
  await db.execute(sql`
    insert into property_tracking as t (property_id, stage, rating, condition, note, discard_reason, sent_to_broker_at, folder, created_at, updated_at)
    select ${target}, stage, rating, condition, note, discard_reason, sent_to_broker_at, folder, created_at, updated_at from property_tracking where property_id = ${old}
    on conflict (property_id) do update set
      stage = case when excluded.updated_at > t.updated_at then excluded.stage else t.stage end,
      discard_reason = case when excluded.updated_at > t.updated_at then excluded.discard_reason else t.discard_reason end,
      rating = coalesce(t.rating, excluded.rating), condition = coalesce(t.condition, excluded.condition), note = coalesce(t.note, excluded.note),
      sent_to_broker_at = coalesce(t.sent_to_broker_at, excluded.sent_to_broker_at), folder = coalesce(t.folder, excluded.folder),
      updated_at = greatest(t.updated_at, excluded.updated_at)`);
  const emptied = sql`not exists (select 1 from listings l where l.property_id = ${old})`;
  await db.execute(sql`update visits set property_id = ${target} where property_id = ${old} and ${emptied}`);
  await db.execute(sql`delete from property_tracking where property_id = ${old} and ${emptied}`);
}
