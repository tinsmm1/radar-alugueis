"use server";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { areas, places, properties, settings } from "@/db/schema";
import { parseCoordinatePair, RMBH_BBOX } from "@/domain/geo";
import { GYM_TIER, GYM_TIERS } from "@/domain/gyms";
import { PLACE_KINDS, type PlacesSummary } from "@/domain/places";
import { logger } from "@/lib/logger";
import { refreshOpportunities } from "../collect/opportunities";
import { geocodePlace } from "../geo/geocode";
import { clearLayerCache } from "../map-layers";
import { analysePoint, refreshPlaces } from "../places/refresh";
import { VILA, VILA_IGNORED } from "../places/seed";
import { loadProfile } from "../profile";
import { withRunLock } from "../run-lock";
import { ActionError, parse, runAction } from "./run-action";

/** Distances and grades follow the edit in the background; what does not fit continues in the next run. */
function recomputeLater() {
  clearLayerCache();
  after(async () => {
    try {
      await withRunLock("collect", async () => {
        await refreshPlaces(Date.now() + 45_000);
        await refreshOpportunities();
      });
    } catch (err) {
      logger.warn({ msg: (err as Error).message.slice(0, 200) }, "places recompute failed");
    }
  });
}

type Located = { lat: number; lng: number; label: string; typed: boolean; approximate: boolean; street: string | null };

/** Typed coordinates or an address → point. */
async function locate(text: string): Promise<Located> {
  const pair = parseCoordinatePair(text);
  if (pair) {
    if (!(pair.lat > RMBH_BBOX.south && pair.lat < RMBH_BBOX.north && pair.lng > RMBH_BBOX.west && pair.lng < RMBH_BBOX.east)) throw new ActionError("Essas coordenadas ficam fora da região de Belo Horizonte.");
    return { ...pair, label: "Coordenadas informadas", typed: true, approximate: false, street: null };
  }
  const hit = await geocodePlace(text);
  if (!hit) throw new ActionError("Endereço não encontrado. Escreva rua, número e bairro, ou cole as coordenadas do Google Maps.");
  const first = text.split(",")[0].trim();
  return { lat: hit.lat, lng: hit.lng, label: hit.label, typed: false, approximate: hit.precision === "bairro", street: /^(r|rua|av|avenida|al|alameda|praça|praca|travessa)[\s.]/i.test(first) ? first : null };
}

const flagInput = z.object({ id: z.int().positive(), on: z.boolean() });

export async function setPlaceHidden(id: number, hidden: boolean) {
  return runAction("setPlaceHidden", async () => {
    const v = parse(flagInput, { id, on: hidden });
    const rows = await getDb().update(places).set({ hidden: v.on, updatedAt: new Date() }).where(eq(places.id, v.id)).returning({ id: places.id });
    if (!rows.length) throw new ActionError("Local não encontrado.");
    recomputeLater();
    return { note: v.on ? "Local escondido. As distâncias serão recalculadas." : "Local de volta. As distâncias serão recalculadas." };
  }, "/admin/locais");
}

/** Changes how much one gym counts; null goes back to the chain list. Kept by `ref` in settings.profile. */
export async function setGymTier(id: number, tier: string | null) {
  return runAction("setGymTier", async () => {
    const v = parse(z.object({ id: z.int().positive(), tier: z.enum(GYM_TIERS).nullable() }), { id, tier });
    const db = getDb();
    const [gym] = await db.update(places).set({ updatedAt: new Date() }).where(and(eq(places.id, v.id), eq(places.kind, "academia"))).returning({ ref: places.ref, name: places.name });
    if (!gym) throw new ActionError("Academia não encontrada.");
    const profile = await loadProfile();
    const gymTiers = { ...profile.gymTiers };
    if (v.tier) gymTiers[gym.ref] = v.tier;
    else delete gymTiers[gym.ref];
    await db.update(settings).set({ profile: { ...profile, gymTiers }, updatedAt: new Date() }).where(eq(settings.id, 1));
    recomputeLater();
    return { note: v.tier ? `${gym.name} agora conta como ${GYM_TIER[v.tier].label.toLowerCase()}.` : `${gym.name} voltou à classificação automática.` };
  }, "/admin/locais");
}

/** The owner takes one vila/favela outline out of the entorno (or puts it back); survives data updates. */
export async function setAreaIgnored(id: number, ignored: boolean) {
  return runAction("setAreaIgnored", async () => {
    const v = parse(flagInput, { id, on: ignored });
    const db = getDb();
    const rows = await db.update(areas).set({ kind: v.on ? VILA_IGNORED : VILA }).where(and(eq(areas.id, v.id), inArray(areas.kind, [VILA, VILA_IGNORED]))).returning({ name: areas.name });
    if (!rows.length) throw new ActionError("Área não encontrada.");
    // Any property may have been decided by this area; the walks are cached, so this is cheap.
    await db.update(properties).set({ placesAt: null }).where(isNotNull(properties.placesAt));
    recomputeLater();
    return { note: v.on ? `${rows[0].name} não conta mais no entorno. As notas serão recalculadas.` : `${rows[0].name} voltou a contar. As notas serão recalculadas.` };
  }, "/admin/locais");
}

const newPlace = z.object({
  kind: z.enum(PLACE_KINDS),
  name: z.string().trim().min(2, "Dê um nome ao local.").max(200),
  brand: z.string().trim().max(100),
  where: z.string().trim().min(3, "Informe o endereço ou as coordenadas.").max(120),
});

export async function addPlace(input: z.input<typeof newPlace>) {
  return runAction("addPlace", async () => {
    const v = parse(newPlace, input);
    const at = await locate(v.where);
    if (at.approximate) throw new ActionError("Só encontrei o bairro. Informe rua e número, ou as coordenadas.");
    await getDb().insert(places).values({
      kind: v.kind, name: v.name, brand: v.brand || null, address: at.typed ? null : v.where, lat: at.lat, lng: at.lng,
      geom: sql`ST_SetSRID(ST_MakePoint(${at.lng}, ${at.lat}), 4326)`, source: "manual", ref: `manual:${randomUUID()}`, updatedAt: new Date(),
    } as never);
    recomputeLater();
    return { label: at.label };
  }, "/admin/locais");
}

const testInput = z.object({ where: z.string().trim().min(3, "Informe o endereço ou as coordenadas.").max(120), floor: z.int().min(0).max(60).nullable() });
export type TestedLocation = { label: string; lat: number; lng: number; summary: PlacesSummary };

/** Address or coordinates → the same analysis a property gets ("Testar localização"). */
export async function testLocation(input: z.input<typeof testInput>) {
  return runAction("testLocation", async (): Promise<TestedLocation> => {
    const v = parse(testInput, input);
    const at = await locate(v.where);
    const summary = await analysePoint(at.lat, at.lng, { street: at.street, floor: v.floor, approximate: at.approximate });
    return { label: at.label, lat: at.lat, lng: at.lng, summary };
  }, "/admin/locais");
}
