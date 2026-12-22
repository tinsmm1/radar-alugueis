import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { listings, notifications, priceWatches, properties, savedSearches } from "@/db/schema";
import { filterFromParams } from "@/domain/filters";
import type { ListingEvent } from "../collect/ingest";
import { followedSince } from "../follow/ids";
import { matchingIds } from "../search";

export type NotificationKind = "novo" | "baixa_preco" | "preco_alvo" | "perfil" | "carregador" | "indisponivel" | "conferir" | "voltou" | "fonte_falhou";

export const KIND_LABEL: Record<NotificationKind, string> = {
  novo: "Novo imóvel na sua busca",
  baixa_preco: "Preço reduzido",
  preco_alvo: "Preço-alvo atingido",
  perfil: "Oportunidade para o seu perfil",
  carregador: "⚡ Imóvel com carregador de carro elétrico",
  indisponivel: "Saiu do ar",
  conferir: "Fora da faixa ou removido, conferir",
  voltou: "Voltou ao ar",
  fonte_falhou: "Fonte com falha",
};

const day = () => new Date().toISOString().slice(0, 10);

/**
 * Turns collection results into notifications of the saved searches, one per kind/property/search/day:
 * properties that started being offered for sale ("novo", so a second agency advertising a known
 * home is not news) and price drops. Followed properties have their own notices (../follow/notify).
 */
export async function notificationsFor(events: ListingEvent[], opened: number[] = []): Promise<number> {
  const db = getDb();
  const ids = [...new Set(events.map((e) => e.listingId))];
  const rows = ids.length ? await db.select({ id: listings.id, propertyId: listings.propertyId, isDemo: listings.isDemo }).from(listings).where(inArray(listings.id, ids)) : [];
  const propertyOf = new Map(rows.filter((r) => !r.isDemo && r.propertyId != null).map((r) => [r.id, r.propertyId!]));
  const demoProps = opened.length ? new Set((await db.select({ id: properties.id }).from(properties).where(and(inArray(properties.id, opened), eq(properties.isDemo, true)))).map((r) => r.id)) : new Set<number>();
  const byKey = new Map<string, { propertyIds: Set<number>; drop: Map<number, number> }>();
  const add = (key: string, pid: number, dropBp?: number) => {
    const entry = byKey.get(key) ?? { propertyIds: new Set(), drop: new Map() };
    entry.propertyIds.add(pid);
    if (dropBp) entry.drop.set(pid, Math.max(entry.drop.get(pid) ?? 0, dropBp));
    byKey.set(key, entry);
  };
  for (const pid of opened) if (!demoProps.has(pid)) add("novo", pid);
  for (const e of events) {
    const pid = propertyOf.get(e.listingId);
    if (pid != null && e.kind === "baixa_preco") add(e.kind, pid, e.dropBp);
  }
  if (!byKey.size) return 0;
  const values: Array<typeof notifications.$inferInsert> = [];
  const followed = await followedSince();
  const searches = await db.select().from(savedSearches);
  for (const s of searches) {
    const f = filterFromParams(new URLSearchParams(s.query));
    for (const kind of ["novo", "baixa_preco"] as const) {
      if ((kind === "novo" && !s.notifyNew) || (kind === "baixa_preco" && !s.notifyDrop)) continue;
      const entry = byKey.get(kind);
      for (const pid of await matchingIds(f, [...(entry?.propertyIds ?? [])])) {
        // Followed homes have their own notice (../follow/notify), one per drop.
        if (kind === "baixa_preco" && followed.has(pid)) continue;
        values.push({ kind, propertyId: pid, savedSearchId: s.id, dedupKey: `${kind}:compra:${pid}:${s.id}:${day()}`, payload: { search: s.name, mode: "compra", dropBp: entry?.drop.get(pid) ?? null } });
      }
    }
  }
  if (!values.length) return 0;
  const inserted = await db.insert(notifications).values(values).onConflictDoNothing().returning({ id: notifications.id });
  return inserted.length;
}


/**
 * Price targets: one "preco_alvo" notification when a followed property's asking price is at or
 * below the owner's target; again only if it falls further. Demo properties are ignored.
 */
export async function checkPriceTargets(): Promise<number> {
  const db = getDb();
  let created = 0;
  const { rows } = await db.execute<{ id: number; property_id: number; target: number; price: number }>(sql`
    select w.id, w.property_id, w.target_cents::bigint as target, p.sale_price_cents::bigint as price
    from price_watches w join properties p on p.id = w.property_id
    where w.mode = 'compra' and w.target_cents is not null and p.status = 'ativo' and not p.is_demo
      and p.for_sale and p.sale_price_cents <= w.target_cents
      and (w.notified_price_cents is null or p.sale_price_cents < w.notified_price_cents)`);
  for (const r of rows) {
    const inserted = await db
      .insert(notifications)
      .values({ kind: "preco_alvo", propertyId: r.property_id, dedupKey: `preco_alvo:compra:${r.property_id}:${r.price}`, payload: { mode: "compra", targetCents: Number(r.target), priceCents: Number(r.price) } })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    created += inserted.length;
    await db.update(priceWatches).set({ notifiedPriceCents: Number(r.price), notifiedAt: new Date() }).where(eq(priceWatches.id, r.id));
  }
  return created;
}

export async function sourceFailed(sourceName: string, error: string): Promise<void> {
  await getDb()
    .insert(notifications)
    .values({ kind: "fonte_falhou", dedupKey: `fonte_falhou:${sourceName}:${day()}`, payload: { source: sourceName, error: error.slice(0, 300) } })
    .onConflictDoNothing();
}

/** Rent alerts from before the purchase-only version stay in the table but are never shown nor sent. */
export const notRent = sql`${notifications.payload}->>'mode' is distinct from 'aluguel'`;

export async function unreadCount(): Promise<number> {
  const [r] = await getDb().execute<{ n: number }>(sql`select count(*)::int as n from notifications n, settings s where s.id = 1 and coalesce(n.payload->>'seen', '') <> 'true' and n.payload->>'mode' is distinct from 'aluguel' and n.created_at > coalesce(s.notifications_seen_at, 'epoch')`).then((x) => x.rows);
  return r?.n ?? 0;
}
