import { isObj, numeric, readJsonLd, text } from "./json-ld";
import { detectFeatures, EMPTY_LISTING, normalizedListingSchema, withImpliedFeatures, type Feature, type NormalizedListing } from "./listing";
import { areaFromText, condoFromText, countFromText, floorFromText, iptuFromText, neighborhoodFromText, rentFromText, salePriceFromText, streetFromText } from "./listing-text";
import { RMBH_BBOX } from "./geo";
import { num, parseArea, parseCount } from "./money";
import type { PageSnapshot } from "./page-snapshot";
import { classifyType, PROPERTY_TYPES, TYPE_LABEL, type PropertyType, type TypeVerdict } from "./property-type";
import { normalizeText, scrubContacts, titleCase } from "./text";

/** The only types of the purchase assistant. */
export const IMPORT_TYPES = PROPERTY_TYPES;
export type ImportType = PropertyType;

/** What was read from a page. Every unknown is null; the owner can correct it in the preview. */
export type ListingDraft = {
  url: string;
  title: string | null;
  description: string | null;
  /** null when the page does not say, or when it is a kind the Radar refuses. */
  type: PropertyType | null;
  /** Why the kind of property is refused ("tipo não aceito: casa"); null when it is accepted or unstated. */
  refusal: string | null;
  deal: "venda" | "aluguel" | null;
  salePriceCents: number | null;
  condoCents: number | null;
  iptuCents: number | null;
  iptuPeriod: "mensal" | "anual" | null;
  areaM2: number | null;
  bedrooms: number | null;
  suites: number | null;
  bathrooms: number | null;
  parking: number | null;
  /** Floor of the apartment; 0 = térreo. */
  floor: number | null;
  features: Feature[];
  photos: string[];
  street: string | null;
  number: string | null;
  neighborhood: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  /** The coordinates do not point at the building (no street number shown by the site). */
  approximate: boolean;
};

/** Balanced JSON value starting at `start`; null when cut or malformed. */
function jsonAt(s: string, start: number): unknown {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) {
      try {
        return JSON.parse(s.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

type Found<T> = { pos: number; value: T };
function find<T>(snap: PageSnapshot, re: RegExp, read: (m: RegExpMatchArray, whole: string) => T | null): Array<Found<T>> {
  const out: Array<Found<T>> = [];
  for (const e of snap.excerpts) {
    for (const m of e.text.matchAll(re)) {
      const value = read(m, e.text);
      if (value != null) out.push({ pos: e.pos + m.index!, value });
    }
  }
  return out;
}
const nearest = <T>(items: Array<Found<T>>, pos: number | null): T | null =>
  items.length === 0 ? null : pos == null ? items[0].value : items.reduce((a, b) => (Math.abs(b.pos - pos) < Math.abs(a.pos - pos) ? b : a)).value;

type Amenities = { areaM2: number | null; bedrooms: number | null; suites: number | null; bathrooms: number | null; parking: number | null; floor: number | null; values: string[] };
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);

function readAmenities(v: unknown): Amenities | null {
  if (!isObj(v)) return null;
  const floor = parseCount(first(v.unitFloor));
  return {
    areaM2: parseArea(first(v.usableAreas)), bedrooms: parseCount(first(v.bedrooms)), suites: parseCount(first(v.suites)), bathrooms: parseCount(first(v.bathrooms)),
    parking: parseCount(first(v.parkingSpaces)),
    // The portal fills 0 when the advertiser did not state the floor.
    floor: floor === 0 ? null : floor,
    values: Array.isArray(v.values) ? v.values.map(String).slice(0, 100) : [],
  };
}

/** Coordinates of the metropolitan area only (0,0 and swapped values are not a location). */
function place(lat: number | null, lng: number | null): { lat: number; lng: number } | null {
  if (lat == null || lng == null) return null;
  return lat > RMBH_BBOX.south && lat < RMBH_BBOX.north && lng > RMBH_BBOX.west && lng < RMBH_BBOX.east ? { lat, lng } : null;
}

const NOT_PHOTO = /logo|avatar|icon|sprite|placeholder|banner|badge|favicon|\.svg(\?|$)|\.gif(\?|$)/i;
/** Usable https photo addresses; portal templates ({width}x{height}) get a real size. */
export function cleanPhotos(urls: string[]): string[] {
  const out = urls
    .map((u) => u.replace("{action}", "crop").replace("{width}", "870").replace("{height}", "653").replace("{description}", "foto").replace(/^http:/i, "https:"))
    .filter((u) => /^https:\/\/[^\s{}<>"]+$/i.test(u) && u.length <= 2_000 && !NOT_PHOTO.test(u) && URL.canParse(u));
  return [...new Set(out)].slice(0, 40);
}

/** Embedded JSON of the page; `known` tells which listing is meant when the page has several. */
function readEmbedded(snap: PageSnapshot, known: { areaM2: number | null; bedrooms: number | null }) {
  const all = find(snap, /"amenities":(?=\{)/g, (m, s) => readAmenities(jsonAt(s, m.index! + m[0].length)));
  const matches = (a: Amenities) => (known.areaM2 == null || a.areaM2 == null || Math.abs(a.areaM2 - known.areaM2) < 1) && (known.bedrooms == null || a.bedrooms == null || a.bedrooms === known.bedrooms);
  // A single home on the page is this listing, even when the card rounds or shows another area.
  const main = all.find((a) => matches(a.value)) ?? (all.length === 1 ? all[0] : null);
  const contradicted = all.length > 0 && !main;
  const pos = main?.pos ?? null;
  const pairs = [
    ...find(snap, /"latitude":\s*"?(-?\d+(?:\.\d+)?)"?,\s*"longitude":\s*"?(-?\d+(?:\.\d+)?)/g, (m) => place(Number(m[1]), Number(m[2]))),
    ...find(snap, /"lat":\s*"?(-?\d+(?:\.\d+)?)"?,\s*"(?:lng|lon)":\s*"?(-?\d+(?:\.\d+)?)/g, (m) => place(Number(m[1]), Number(m[2]))),
  ];
  const distinct = new Set(pairs.map((p) => `${p.value.lat.toFixed(5)},${p.value.lng.toFixed(5)}`)).size;
  const quoted = (key: string) => find(snap, new RegExp(`"${key}":\\s*"([^"]{1,200})"`, "g"), (m) => m[1].trim() || null);
  const medias = find(snap, /"medias":(?=\[)/g, (m, s) => {
    const end = s.indexOf("]", m.index! + m[0].length);
    const body = s.slice(m.index, end < 0 ? undefined : end);
    const urls = cleanPhotos([...body.matchAll(/https:\/\/[^"\\\s<>]+/g)].map((x) => x[0]).filter((u) => !/youtu|vimeo|\.mp4/i.test(u)));
    return urls.length ? urls : null;
  });
  // Several places and nothing that says which one is this listing: unknown, not the first.
  const usable = !contradicted && (distinct === 1 || (distinct > 1 && pos != null));
  return {
    amenities: main?.value ?? null,
    location: usable ? nearest(pairs, pos) : null,
    street: contradicted ? null : nearest(quoted("street"), pos),
    number: contradicted ? null : nearest(quoted("streetNumber"), pos),
    photos: contradicted ? [] : (nearest(medias, pos) ?? []),
    unit: contradicted ? null : nearest(find(snap, /"unitTypes":\s*\[?\s*"([A-Z_]+)"/g, (m) => m[1]), pos),
    business: contradicted ? null : nearest(find(snap, /"businessType":\s*\[?\s*"([A-Z_]+)"/g, (m) => m[1]), pos),
  };
}

/**
 * Kind of property from short texts, in order: the first one that names a kind decides, and a
 * refused kind (casa, lote, sala comercial…) is an answer too, never "unknown".
 */
export function kindFrom(unit: string | null, ...titles: Array<string | null | undefined>): Pick<ListingDraft, "type" | "refusal"> {
  const answer = (v: TypeVerdict) => (v.ok ? (v.type ? { type: v.type, refusal: null } : null) : { type: null, refusal: v.reason });
  for (const title of titles) {
    // What follows "|" is the name of the site ("… | Casa Mineira Imóveis").
    const stated = (title ?? "").split(" | ")[0];
    const said = classifyType({ title: stated });
    if (said.ok && !said.type) continue;
    return answer(classifyType({ title: stated, unit }))!;
  }
  return answer(classifyType({ unit })) ?? { type: null, refusal: null };
}

function dealFrom(...hints: Array<string | null | undefined>): "venda" | "aluguel" | null {
  const t = normalizeText(hints.filter(Boolean).join(" "));
  if (/\b(venda|a venda|vender|vende|vendo|comprar|compra|sale)\b/.test(t)) return "venda";
  return /\b(aluguel|alugar|aluga|alugo|locacao|rental|rent)\b/.test(t) ? "aluguel" : null;
}

const clean = (s: string | null | undefined, max: number): string | null => {
  const t = scrubContacts((s ?? "").trim()).slice(0, max).trim();
  return t || null;
};

/** Any listing page → draft: schema.org, then embedded JSON, then Portuguese text. */
export function extractListing(snap: PageSnapshot, known: { id?: string | null; areaM2?: number | null; bedrooms?: number | null } = {}): ListingDraft {
  const ld = readJsonLd(snap.jsonLd, known.id ?? null);
  const metaTitle = snap.metas["og:title"] || snap.title;
  const metaText = snap.metas["og:description"] || snap.metas.description || "";
  const title = ld?.name ?? metaTitle;
  const description = ld?.description ?? metaText;
  // The listing's own words come before the visible text, which also carries menus and other ads.
  const own = [title, metaTitle, description, metaText].filter(Boolean).join("\n");
  const all = `${own}\n${snap.text}`;
  const pick = <T>(read: (t: string) => T | null): T | null => read(own) ?? read(snap.text);
  const areaM2 = known.areaM2 ?? ld?.areaM2 ?? pick(areaFromText);
  const statedBedrooms = known.bedrooms ?? ld?.bedrooms ?? pick((t) => countFromText(t, "bedrooms"));
  const emb = readEmbedded(snap, { areaM2, bedrooms: statedBedrooms });
  const am = emb.amenities;
  const iptu = iptuFromText(own) ?? iptuFromText(snap.text);
  const address = ld?.street ? { street: ld.street, number: null } : pick(streetFromText);
  const parsedLd = ld?.street ? streetFromText(ld.street) : null;
  const metaPrice = numeric(snap.metas["product:price:amount"] ?? snap.metas["og:price:amount"]);
  let deal: ListingDraft["deal"] = emb.business === "SALE" ? "venda" : emb.business === "RENTAL" ? "aluguel" : ld?.lease ? "aluguel" : dealFrom(decodeURIComponentSafe(snap.url), title, metaTitle);
  const structured = ld?.priceCents ?? (metaPrice ? Math.round(metaPrice * 100) : null);
  // Below R$ 30 mil a structured price is a monthly rent.
  const saleStructured = structured != null && structured >= 3_000_000 ? structured : null;
  const salePriceCents = deal === "aluguel" ? null : (saleStructured ?? salePriceFromText(own) ?? salePriceFromText(snap.text));
  if (deal == null) deal = salePriceCents != null ? "venda" : structured != null || rentFromText(all) != null ? "aluguel" : null;
  const ldPlace = ld ? place(ld.lat, ld.lng) : null;
  const location = ldPlace ?? emb.location;
  const number = emb.number ?? parsedLd?.number ?? address?.number ?? null;
  const bairro = ld?.neighborhood ?? pick(neighborhoodFromText);
  return {
    url: snap.url,
    title: clean(title, 300), description: clean(description || snap.text.slice(0, 1_500), 20_000),
    ...kindFrom(emb.unit ?? (ld?.type && /^(house|singlefamilyresidence)$/i.test(ld.type) ? "house" : ld?.type ?? null), title, metaTitle, decodeURIComponentSafe(new URL(snap.url).pathname)),
    deal, salePriceCents,
    condoCents: pick(condoFromText), iptuCents: iptu?.cents ?? null, iptuPeriod: iptu?.period ?? null,
    areaM2: areaM2 ?? am?.areaM2 ?? null, bedrooms: statedBedrooms ?? am?.bedrooms ?? null,
    suites: am?.suites ?? pick((t) => countFromText(t, "suites")), bathrooms: ld?.bathrooms ?? am?.bathrooms ?? pick((t) => countFromText(t, "bathrooms")),
    parking: am?.parking ?? pick((t) => countFromText(t, "parking")),
    floor: am?.floor ?? floorFromText(own) ?? floorFromText(snap.text),
    features: detectFeatures(title, description, am?.values.join(" ").replace(/_/g, " ")),
    photos: cleanPhotos([...emb.photos, ...(ld?.images ?? []), ...(snap.metas["og:image"] ? [snap.metas["og:image"]] : []), ...(emb.photos.length ? [] : snap.images)]),
    street: text(emb.street, 200) ?? parsedLd?.street ?? text(address?.street, 200), number: text(number, 20),
    neighborhood: bairro ? titleCase(bairro).slice(0, 120) : null,
    city: ld?.city ?? (/belo horizonte/i.test(all) ? "Belo Horizonte" : null),
    lat: location?.lat ?? null, lng: location?.lng ?? null, approximate: location != null && !/\d/.test(number ?? ""),
  };
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export type Verdict = { ok: true; type: ImportType } | { ok: false; reason: string };
/** Only homes for sale of the three allowed types; an unstated type is an apartment. No price, size or region limit. */
export function purchaseVerdict(d: Pick<ListingDraft, "type" | "refusal" | "deal" | "salePriceCents">): Verdict {
  if (d.deal === "aluguel") return { ok: false, reason: "é anúncio de aluguel" };
  if (d.refusal) return { ok: false, reason: d.refusal };
  if (d.salePriceCents == null) return { ok: false, reason: "sem preço de venda no anúncio" };
  return { ok: true, type: d.type ?? "apartamento" };
}

/**
 * Draft → stored listing. INTEGRATOR: this is the single place where imports become a
 * NormalizedListing; once it has `floor`, pass `floor: d.floor` here (nothing else to change).
 */
export function draftToListing(d: ListingDraft, externalId: string, type: ImportType): NormalizedListing | null {
  const where = d.neighborhood ?? "Belo Horizonte";
  const made = [TYPE_LABEL[type], d.bedrooms != null && `${d.bedrooms} quartos`, d.areaM2 != null && `${num(d.areaM2)} m²`, where].filter(Boolean).join(", ");
  const res = normalizedListingSchema.safeParse(
    withImpliedFeatures({
      ...EMPTY_LISTING, externalId, url: d.url, title: d.title ?? made, description: d.description, type, purposes: ["compra"], salePriceCents: d.salePriceCents,
      condoCents: d.condoCents, iptuCents: d.iptuCents, iptuPeriod: d.iptuCents == null ? null : d.iptuPeriod, areaM2: d.areaM2, bedrooms: d.bedrooms, suites: d.suites,
      bathrooms: d.bathrooms, parking: d.parking, features: d.features, photos: d.photos, street: d.street, number: d.number, neighborhood: d.neighborhood, city: d.city,
      lat: d.lat, lng: d.lng, addressHidden: d.approximate,
    }),
  );
  return res.success ? res.data : null;
}
