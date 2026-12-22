import "server-only";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import { getDb } from "@/db";
import type { numbersSchema } from "@/lib/import-messages";
import { settle } from "../collect/source-run";
import { inRegion } from "../search";

/** Ad number of a ZAP address in `l.url`; null for other sites. */
const AD = sql.raw("(case when l.url ~ '^https?://(www\\.)?zapimoveis\\.com\\.br/imovel/' then substring(l.url from '([0-9]{8,12})/?([?#].*)?$') end)");
/** Ads opened one by one in a single pass of the button (about ten minutes). */
const MAX_PENDING = 600;

/**
 * Fills the street number of ads already in the base (never replaces a known one) and groups them
 * again: with the full address, ads of the same home are recognised. `seen` were read on the portal
 * and state no number, so they are not opened again. Returns how many were filled.
 */
export async function completeNumbers({ items, seen }: z.output<typeof numbersSchema>): Promise<number> {
  const db = getDb();
  if (seen.length) await db.execute(sql`update listings l set address_checked_at = now() where l.number is null and l.address_checked_at is null and ${AD} in (select jsonb_array_elements_text(${JSON.stringify(seen)}::jsonb))`);
  if (!items.length) return 0;
  const values = sql.join([...new Map(items.map((i) => [i.id, i])).values()].map((i) => sql`(${i.id}::text, ${i.number}::text, ${i.street || null}::text)`), sql`, `);
  const { rows } = await db.execute<{ id: number }>(sql`update listings l set number = v.number, street = coalesce(l.street, v.street), address_checked_at = now(), updated_at = now()
    from (values ${values}) as v(ad, number, street) where l.number is null and ${AD} = v.ad returning l.id`);
  if (rows.length) await settle(rows.map((r) => Number(r.id)), [], { quiet: true });
  return rows.length;
}

/** Ads of the region still without a number and never opened, followed homes first. */
export async function pendingNumbers(): Promise<string[]> {
  const { rows } = await getDb().execute<{ ad: string }>(sql`select ${AD} as ad from listings l join properties on properties.id = l.property_id
    where l.number is null and l.address_checked_at is null and l.status = 'ativo' and l.sale_price_cents is not null and not l.is_demo and ${AD} is not null and ${inRegion} is not false
    group by 1 order by bool_or(exists (select 1 from property_tracking t where t.property_id = l.property_id)) desc, max(l.first_seen_at) desc limit ${MAX_PENDING}`);
  return rows.map((r) => r.ad);
}
