import bairros from "@/data/bairros-regiao.json";
import { haversine } from "./geo";
import { normalizeText } from "./text";

/**
 * The owner's region of interest: every bairro named by the owner ("citado"), enclosed by them
 * ("dentro") or around them ("vizinho"). All the default ones count equally; the others stay as
 * options. Names are compared normalised (accents, "Sto"/"Sta"/"S."/"Jd"…, known aliases).
 */
export type RegionBairro = {
  name: string;
  aliases: string[];
  regional: string;
  class: "citado" | "dentro" | "vizinho";
  /** Part of the region unless the owner chooses otherwise. */
  defaultSelected: boolean;
  /** Name and address slug used by ZAP; null when the portal has no page for it. */
  zapName: string | null;
  zapSlug: string | null;
};
type Area = Omit<RegionBairro, "class"> & { class: RegionBairro["class"] | "vila"; lat: number; lng: number; areaKm2: number | null };

const AREAS = bairros as Area[];
export const REGION_BAIRROS: readonly RegionBairro[] = AREAS.filter((b) => b.class !== "vila").map((b) => ({
  name: b.name, aliases: b.aliases, regional: b.regional, class: b.class as RegionBairro["class"], defaultSelected: b.defaultSelected, zapName: b.zapName, zapSlug: b.zapSlug,
}));
export const DEFAULT_BAIRROS: readonly string[] = REGION_BAIRROS.filter((b) => b.defaultSelected).map((b) => b.name);

const SHORT: Array<[RegExp, string]> = [[/^bairro /, ""], [/^sto /, "santo "], [/^sta /, "santa "], [/^s /, "sao "], [/^(jd|jard) /, "jardim "], [/^(pq|pqe) /, "parque "], [/^conj /, "conjunto "], [/^cid /, "cidade "], [/ (bh|belo horizonte)$/, ""]];

/** Comparison key of a bairro name. */
export const bairroKey = (name: string | null | undefined): string => SHORT.reduce((s, [re, to]) => s.replace(re, to), normalizeText(name));

const BY_KEY = new Map(REGION_BAIRROS.flatMap((b) => [b.name, ...b.aliases, ...(b.zapName ? [b.zapName] : [])].map((n) => [bairroKey(n), b] as const)));

/** The listed bairro for a listing's spelling (default or optional), or null. */
export const regionBairro = (name: string | null | undefined): RegionBairro | null => BY_KEY.get(bairroKey(name)) ?? null;

/**
 * Listed bairro or vila that probably contains a point. There are no outlines here: each area is
 * taken as a circle of its size around its centre, and the one the point is deepest in wins.
 */
export function areaAt(lat: number, lng: number): { name: string; class: Area["class"] } | null {
  let best: { area: Area; power: number } | null = null;
  for (const area of AREAS) {
    if (area.areaKm2 == null) continue;
    const radius = Math.sqrt((area.areaKm2 * 1e6) / Math.PI);
    const d = haversine(lat, lng, area.lat, area.lng);
    if (d > radius * 1.4) continue;
    const power = d * d - radius * radius;
    if (!best || power < best.power) best = { area, power };
  }
  return best && { name: best.area.name, class: best.area.class };
}

/**
 * Whether a listing is in the region (the default bairros, or `selected` names). A recognised
 * bairro decides by name. Any other name, vilas such as "Ventosa" included, counts only when the
 * coordinates fall inside a chosen bairro.
 */
export function inRegion(p: { neighborhood: string | null; lat: number | null; lng: number | null }, selected: readonly string[] = DEFAULT_BAIRROS): boolean {
  const chosen = new Set((selected.length ? selected : DEFAULT_BAIRROS).map((s) => bairroKey(regionBairro(s)?.name ?? s)));
  const listed = regionBairro(p.neighborhood);
  if (listed) return chosen.has(bairroKey(listed.name));
  if (chosen.has(bairroKey(p.neighborhood))) return true;
  const area = p.lat != null && p.lng != null ? areaAt(p.lat, p.lng) : null;
  return area != null && chosen.has(bairroKey(area.name));
}
