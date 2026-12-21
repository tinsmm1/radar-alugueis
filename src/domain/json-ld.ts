import { parseArea, parseCount } from "./money";

type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
export const text = (v: unknown, max = 300): string | null => {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};
export const numeric = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};

const HOME = /^(product|apartment|house|singlefamilyresidence|residence|accommodation|realestatelisting|offer|suite|place|individualproduct)$/i;

export type LdListing = {
  name: string | null; description: string | null; type: string | null; priceCents: number | null; lease: boolean;
  areaM2: number | null; bedrooms: number | null; bathrooms: number | null;
  street: string | null; neighborhood: string | null; city: string | null; lat: number | null; lng: number | null; images: string[];
};

function nodesOf(blocks: string[]): Obj[] {
  const out: Obj[] = [];
  const visit = (v: unknown, depth: number) => {
    if (depth > 5 || out.length > 60) return;
    for (const x of list(v)) {
      if (!isObj(x)) continue;
      out.push(x);
      for (const k of ["@graph", "mainEntity", "itemOffered", "about"]) visit(x[k], depth + 1);
    }
  };
  for (const b of blocks) {
    try {
      visit(JSON.parse(b.replace(/[\u0000-\u001f]+/g, " ")), 0);
    } catch {
      // Broken JSON-LD is common; the other sources of the page still count.
    }
  }
  return out;
}

const typesOf = (n: Obj) => list(n["@type"]).map(String);
const quantity = (v: unknown): unknown => (isObj(v) ? v.value ?? v.minValue : Array.isArray(v) ? quantity(v[0]) : v);

/** schema.org data of the listing itself (lists of other listings are ignored); null when absent. */
export function readJsonLd(blocks: string[], id: string | null = null): LdListing | null {
  const nodes = nodesOf(blocks).filter((n) => typesOf(n).some((t) => HOME.test(t)));
  if (!nodes.length) return null;
  const main = (id && nodes.find((n) => JSON.stringify([n.url, n.sku, n["@id"], n.productID]).includes(id))) || nodes[0];
  // Fields may be split between the offer/listing and the home it describes: the main node wins.
  const related = [main, ...["itemOffered", "about", "mainEntity"].flatMap((k) => list(main[k]).filter(isObj))];
  const get = (k: string): unknown => related.map((n) => n[k]).find((v) => v != null && v !== "");
  const offers = related.flatMap((n) => [...list(n.offers), ...(typesOf(n).some((t) => /^offer$/i.test(t)) ? [n] : [])]).filter(isObj);
  const price = offers.map((o) => numeric(o.price ?? o.lowPrice ?? (isObj(o.priceSpecification) ? o.priceSpecification.price : null))).find((p) => p != null && p > 0) ?? null;
  const address = get("address");
  const a = isObj(address) ? address : {};
  const geo = get("geo");
  const g = isObj(geo) ? geo : {};
  const locality = text(a.addressLocality, 120);
  const region = text(a.addressRegion, 120);
  const cityFirst = locality != null && /^belo horizonte$/i.test(locality);
  const cityInRegion = region != null && /belo horizonte/i.test(region);
  return {
    name: text(main.name), description: typeof get("description") === "string" ? String(get("description")).slice(0, 20_000) : null,
    type: typesOf(main).concat(related.slice(1).flatMap(typesOf)).find((t) => /apartment|house|residence/i.test(t)) ?? null,
    priceCents: price == null ? null : Math.round(price * 100),
    lease: offers.some((o) => /lease|rent/i.test(String(o.businessFunction ?? ""))),
    areaM2: parseArea(quantity(get("floorSize"))),
    bedrooms: parseCount(quantity(get("numberOfBedrooms"))),
    bathrooms: parseCount(quantity(get("numberOfBathroomsTotal") ?? get("numberOfFullBathrooms"))),
    street: text(a.streetAddress, 200),
    // Some portals put the bairro in addressLocality and the city in addressRegion.
    neighborhood: cityInRegion && !cityFirst ? locality : text(a.addressNeighborhood ?? a.neighborhood, 120),
    city: cityFirst || cityInRegion ? "Belo Horizonte" : locality,
    lat: numeric(g.latitude), lng: numeric(g.longitude),
    images: related.flatMap((n) => list(n.image)).map((i) => (isObj(i) ? (i.contentUrl ?? i.url) : i)).filter((u): u is string => typeof u === "string"),
  };
}
