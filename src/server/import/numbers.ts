import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { NUMBERS_BATCH, numberSchema } from "@/lib/import-messages";
import { settle } from "../collect/source-run";

export const numbersSchema = z.array(numberSchema).min(1).max(NUMBERS_BATCH);

/**
 * Fills the street number of ads already in the base (never replaces a known one) and groups them
 * again: with the full address, ads of the same home are recognised. Returns how many were filled.
 */
export async function completeNumbers(items: z.output<typeof numbersSchema>): Promise<number> {
  const values = sql.join([...new Map(items.map((i) => [i.id, i])).values()].map((i) => sql`(${i.id}::text, ${i.number}::text, ${i.street || null}::text)`), sql`, `);
  const { rows } = await getDb().execute<{ id: number }>(sql`update listings l set number = v.number, street = coalesce(l.street, v.street), updated_at = now()
    from (values ${values}) as v(ad, number, street)
    where l.number is null and l.url ~ '^https?://(www\\.)?zapimoveis\\.com\\.br/imovel/' and substring(l.url from '([0-9]{8,12})/?([?#].*)?$') = v.ad returning l.id`);
  if (rows.length) await settle(rows.map((r) => Number(r.id)), [], { quiet: true });
  return rows.length;
}
