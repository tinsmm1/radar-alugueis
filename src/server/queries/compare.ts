import "server-only";
import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { properties } from "@/db/schema";
import type { CompareItem, EvStatus } from "@/domain/compare";
import { noiseOf, placesOf, surroundingsOf } from "@/domain/places-extras";
import type { Checklist } from "@/domain/tracking";
/** Same limit as the client store in src/lib/compare.ts (a "use client" module cannot export values to the server). */
import { COMPARE_MAX } from "@/lib/compare-limit";
import { listingUrl, propertyTitle, trackingOf } from "../tracking/queries";

export const COMPARE_LIMIT = COMPARE_MAX;

/** What the owner saw in the garage beats the listing; silence in both stays unknown. */
function evStatus(features: string[], checklist: Checklist | null): EvStatus | null {
  const seen = checklist?.items.carregador?.status;
  if (seen === "ruim") return "inviavel";
  if (features.includes("carregador_eletrico")) return "carregador";
  if (features.includes("preparo_carregador")) return "preparo";
  return seen === "bom" ? "viavel" : null;
}

/** Up to COMPARE_LIMIT properties in the requested order (unknown ids are dropped). */
export async function compareItems(ids: number[]): Promise<CompareItem[]> {
  const wanted = [...new Set(ids.filter((i) => Number.isInteger(i) && i > 0))].slice(0, COMPARE_LIMIT);
  if (!wanted.length) return [];
  const [rows, followed] = await Promise.all([getDb().select({ r: properties, url: listingUrl }).from(properties).where(inArray(properties.id, wanted)), trackingOf(wanted)]);
  const byId = new Map(rows.map((x) => [x.r.id, x]));
  return wanted.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const { r, url } = row;
    const places = placesOf(r.placesSummary);
    const near = (kind: "academia" | "supermercado" | "drogaria" | "shopping") => places?.nearby[kind]?.[0] ?? null;
    const t = followed.get(id)?.tracking ?? null;
    const done = followed.get(id)?.done ?? [];
    const last = done[0] ?? null;
    return [{
      id, title: propertyTitle(r), photo: r.photo, url, isDemo: r.isDemo, status: r.status, neighborhood: r.neighborhood, regional: r.regional,
      salePriceCents: r.salePriceCents, salePriceM2Cents: r.salePriceM2Cents, condoCents: r.condoCents, iptuMonthlyCents: r.iptuMonthlyCents,
      areaM2: r.areaM2, bedrooms: r.bedrooms, suites: r.suites, bathrooms: r.bathrooms, parking: r.parking, floor: t?.floor ?? r.floor,
      placesKnown: places != null, approximate: places?.approximate ?? false,
      gym: near("academia"), market: near("supermercado"), drugstore: near("drogaria"), mall: near("shopping"),
      locationScore: r.locationScore ?? places?.score ?? null, surroundings: surroundingsOf(r.placesSummary), noise: noiseOf(r.placesSummary), commuteMinutes: r.commuteMinutes,
      ev: evStatus(r.features, done.find((v) => v.checklist?.items.carregador?.status)?.checklist ?? null), grade: r.saleEvalScore,
      stage: t?.stage ?? null, condition: t?.condition ?? null, rating: t?.rating ?? null, note: t?.note ?? null,
      lastVisit: last && { at: last.at, rating: last.rating, comment: last.comment },
    }];
  });
}
