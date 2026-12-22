import { classifyType, detectFeatures, EMPTY_LISTING, inScope, normalizedListingSchema, RENT_ONLY, saleOnly, withImpliedFeatures, type Mode, type NormalizedListing } from "./listing";
import { parseFloor } from "./floor";
import { parseArea, parseCount, parseMoney } from "./money";
import { trimRaw } from "./raw-trim";
import { normalizeText, titleCase } from "./text";

/**
 * Apify datasets: the items produced by scrapers of ZAP, Viva Real, OLX, QuintoAndar, Imovelweb, Loft…
 * Every actor uses its own field names, so this mapper is tolerant: it reads both the "glue API"
 * shape used by ZAP/Viva Real (listing.pricingInfos, address.point, usableAreas[]) and flat shapes
 * (price, rent, area, neighborhood, latitude…). Contact fields (phones, e-mails) are never read.
 */
export type ApifyResult = { listings: NormalizedListing[]; raws: Record<string, unknown>; skipped: Record<string, number> };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** First non-empty value among dotted paths ("listing.address.neighborhood"); arrays give their first element. */
function pick(item: Obj, ...paths: string[]): unknown {
  for (const path of paths) {
    let cur: unknown = item;
    for (const key of path.split(".")) {
      if (Array.isArray(cur)) cur = cur[0];
      cur = isObj(cur) ? cur[key] : undefined;
    }
    if (Array.isArray(cur)) cur = cur.length ? cur[0] : undefined;
    if (cur != null && cur !== "") return cur;
  }
  return undefined;
}

function str(v: unknown, max = 300): string | null {
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Shared prefixes where actors nest the listing body. */
const ROOTS = ["", "listing.", "data.", "property.", "imovel."];
function p(item: Obj, ...keys: string[]): unknown {
  return pick(item, ...ROOTS.flatMap((r) => keys.map((k) => r + k)));
}

type Pricing = { businessType?: unknown; price?: unknown; monthlyCondoFee?: unknown; yearlyIptu?: unknown; rentalInfo?: unknown };

function pricingInfos(item: Obj): Pricing[] {
  const list = pick(item, "listing.pricingInfos") ?? undefined;
  const raw = (isObj(item.listing) && Array.isArray(item.listing.pricingInfos) ? item.listing.pricingInfos : Array.isArray(item.pricingInfos) ? item.pricingInfos : list ? [list] : []) as unknown[];
  return raw.filter(isObj) as Pricing[];
}

function photoUrls(item: Obj): string[] {
  const out: string[] = [];
  const lists = [item.medias, item.images, item.photos, item.imagens, item.fotos, isObj(item.listing) ? item.listing.medias : undefined, isObj(item.listing) ? item.listing.images : undefined];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const m of list) {
      const u = typeof m === "string" ? m : isObj(m) ? str(m.url ?? m.src ?? m.original ?? m.href, 2000) : null;
      if (!u) continue;
      // ZAP/Viva Real image templates: ".../{action}/{width}x{height}/..."
      const fixed = u.replace("{action}", "crop").replace("{width}", "870").replace("{height}", "653");
      if (/^https?:\/\//i.test(fixed)) out.push(fixed);
    }
  }
  const cover = str(item.photo, 2000);
  if (!out.length && cover && /^https?:\/\//i.test(cover)) out.push(cover);
  return [...new Set(out)].slice(0, 40);
}

function linkOf(item: Obj): string | null {
  const href = str(pick(item, "url", "link.href", "link", "href", "detailUrl", "listingUrl", "listing.link.href"), 2000);
  if (!href) return null;
  if (/^https?:\/\//i.test(href)) return href;
  return null;
}

/** ".../imovel/venda-apartamento-...-id-2745612345/" → "2745612345"; the slug changes with the listing, the id does not. */
const portalId = (link: string | null): string | null => (link && /-id-(\d{6,})/.exec(link)?.[1]) || link;

/** "RENTAL" / "SALE" / "aluguel" / "venda" / "For Rent"… → mode. */
function modeOf(v: unknown): Mode | null {
  const t = String(v ?? "").toLowerCase();
  if (/rent|alug|loca/.test(t)) return "aluguel";
  if (/sale|sell|vend|compra|buy/.test(t)) return "compra";
  return null;
}

const COMMERCIAL_UNIT = /COMMERCIAL|OFFICE|BUSINESS|SHED|DEPOSIT|WAREHOUSE|LAND|ALLOTMENT|FARM|RANCH|BUILDING|STORE|HOTEL|PARKING/;
const COMMERCIAL_TEXT = /\b(sala comercial|salas comerciais|conjunto comercial|ponto comercial|loja|galpao|deposito|armazem|terreno|lote|predio comercial|escritorio|consultorio|andar corrido)\b/;

/** Commercial property, land and farms are out of scope. */
export function isCommercial(usage: string | null, typeHint: string | null, title: string | null): boolean {
  if (usage && /COMMERCIAL/i.test(usage)) return true;
  if (typeHint && COMMERCIAL_UNIT.test(typeHint.toUpperCase())) return true;
  return !!title && COMMERCIAL_TEXT.test(normalizeText(title)) && !/\b(apartamento|apto|casa|cobertura)\b/.test(normalizeText(title));
}

export function mapApifyItem(item: Obj, fallbackMode: Mode | null): NormalizedListing | { skip: string } {
  const externalId = str(p(item, "id", "listingId", "externalId", "code", "codigo", "legacyId", "listId"), 200) ?? portalId(linkOf(item));
  if (!externalId) return { skip: "sem identificador" };

  let rentCents: number | null = null;
  let salePriceCents: number | null = null;
  let condoCents: number | null = null;
  let iptuCents: number | null = null;
  let iptuPeriod: "mensal" | "anual" | null = null;

  for (const pi of pricingInfos(item)) {
    const mode = modeOf(pi.businessType);
    const price = parseMoney(pi.price ?? (isObj(pi.rentalInfo) ? pi.rentalInfo.monthlyRentalTotalPrice : undefined));
    if (mode === "aluguel" && price) rentCents = price;
    if (mode === "compra" && price) salePriceCents = price;
    condoCents ??= parseMoney(pi.monthlyCondoFee);
    if (iptuCents == null && pi.yearlyIptu != null) {
      iptuCents = parseMoney(pi.yearlyIptu);
      if (iptuCents != null) iptuPeriod = "anual";
    }
  }

  if (rentCents == null) rentCents = parseMoney(p(item, "rent", "rentPrice", "rentalPrice", "aluguel", "valorAluguel", "monthlyRent"));
  if (salePriceCents == null) salePriceCents = parseMoney(p(item, "salePrice", "sellPrice", "precoVenda", "valorVenda"));
  const genericPrice = parseMoney(p(item, "price", "preco", "valor", "priceValue", "price.value", "price.amount"));
  if (genericPrice != null && rentCents == null && salePriceCents == null) {
    const mode = modeOf(p(item, "businessType", "business", "transaction", "transactionType", "operationType", "purpose", "finalidade", "negocio", "type")) ?? fallbackMode;
    // Without a stated deal, a price under R$ 30 mil is a rent, above it a sale.
    if (mode === "aluguel" || (mode == null && genericPrice < 3_000_000)) rentCents = genericPrice;
    else salePriceCents = genericPrice;
  }
  condoCents ??= parseMoney(p(item, "condoFee", "condominium", "condominio", "valorCondominio", "monthlyCondoFee", "condo_fee_monthly", "condo_fee"));
  if (iptuCents == null) {
    const yearly = parseMoney(p(item, "yearlyIptu", "iptuAnual", ...(/year|anual/i.test(String(item.iptu_period ?? "")) ? ["iptu"] : [])));
    const monthly = parseMoney(p(item, "iptu", "iptuMensal", "monthlyIptu"));
    if (yearly != null) [iptuCents, iptuPeriod] = [yearly, "anual"];
    else if (monthly != null) [iptuCents, iptuPeriod] = [monthly, "mensal"];
  }
  if (salePriceCents != null && salePriceCents < 1_000_000) salePriceCents = null;

  const purposes: Mode[] = [];
  if (rentCents) purposes.push("aluguel");
  if (salePriceCents) purposes.push("compra");
  if (!purposes.length) return { skip: "sem preço" };

  const title = str(p(item, "title", "titulo", "name"));
  const description = str(p(item, "description", "descricao", "desc"), 20_000);
  const typeHint = str(p(item, "unitTypes", "propertyType", "property_type", "type", "tipo", "unitType", "category"));
  const usage = str(p(item, "usageType", "usage", "finalidadeUso"));
  if (isCommercial(usage, typeHint, title)) return { skip: "não residencial" };
  if (!salePriceCents) return { skip: RENT_ONLY };
  const verdict = classifyType({ title, unit: typeHint });
  if (!verdict.ok) return { skip: verdict.reason };
  const amenities = p(item, "amenities", "features", "caracteristicas");
  const amenityText = Array.isArray(amenities) ? amenities.map(String).join(" ").replace(/_/g, " ") : str(amenities, 2000);
  const allAmenities = [isObj(item.listing) ? item.listing.amenities : undefined, item.amenities, item.features].flatMap((a) => (Array.isArray(a) ? a.map(String) : [])).join(" ").replace(/_/g, " ");

  const lat = num(p(item, "address.point.lat", "address.geoLocation.location.lat", "location.lat", "latitude", "address_latitude", "lat", "geo.lat", "coordinates.lat"));
  const lng = num(p(item, "address.point.lon", "address.point.lng", "address.geoLocation.location.lon", "location.lng", "location.lon", "longitude", "address_longitude", "lng", "lon", "geo.lng", "coordinates.lng"));
  const city = str(p(item, "address.city", "city", "address_city", "cidade", "location.city"), 120);
  const neighborhood = str(p(item, "address.neighborhood", "neighborhood", "neighbourhood", "address_neighborhood", "bairro", "location.neighborhood", "address.district", "district"), 120);
  const advertiserName = str(pick(item, "account.name", "advertiser.name", "publisher.name", "realEstate.name", "imobiliaria", "agency.name", "listing.advertiserName", "advertiserName", "advertiser_name", "advertiser"), 200);

  const candidate: NormalizedListing = {
    ...EMPTY_LISTING,
    externalId,
    url: linkOf(item),
    title,
    description,
    // The robot only searches apartments: a listing that names no type is one.
    type: verdict.type ?? "apartamento",
    purposes,
    rentCents,
    salePriceCents,
    condoCents,
    iptuCents,
    iptuPeriod,
    areaM2: parseArea(p(item, "usableAreas", "usableArea", "usable_area_m2", "areaM2", "area", "areaUtil", "totalAreas", "totalArea", "total_area_m2", "totalAreaM2", "size", "metragem")),
    bedrooms: parseCount(p(item, "bedrooms", "quartos", "rooms", "dormitorios")),
    suites: parseCount(p(item, "suites", "suítes")),
    bathrooms: parseCount(p(item, "bathrooms", "banheiros")),
    parking: parseCount(p(item, "parkingSpaces", "parking_spaces", "parking", "vagas", "garage", "garages")),
    floor: parseFloor(p(item, "unitFloor", "floor", "andar")),
    features: detectFeatures(title, description, amenityText, allAmenities),
    advertiserType: advertiserName ? "imobiliaria" : null,
    advertiserName,
    photos: photoUrls(item),
    street: str(p(item, "address.street", "street", "address_street", "rua", "logradouro"), 200),
    number: str(p(item, "address.streetNumber", "streetNumber", "street_number", "address_number", "numero"), 20),
    neighborhood: neighborhood && titleCase(neighborhood),
    city: city && titleCase(city),
    postalCode: str(p(item, "address.zipCode", "zipCode", "zip_code", "zip", "address_zip", "cep", "postalCode"), 12),
    addressHidden: item.locationApproximate === true || item.location_approximate === true,
    lat: lat != null && lat >= -90 && lat <= 90 && lat !== 0 ? lat : null,
    lng: lng != null && lng >= -180 && lng <= 180 && lng !== 0 ? lng : null,
  };
  if (!inScope(candidate)) return { skip: "fora de Belo Horizonte" };
  const valid = normalizedListingSchema.safeParse(withImpliedFeatures(saleOnly(candidate) ?? candidate));
  if (!valid.success) return { skip: "dados inválidos" };
  return valid.data;
}

export function parseApifyItems(items: unknown, fallbackMode: Mode | null = null): ApifyResult {
  const listings: NormalizedListing[] = [];
  const raws: Record<string, unknown> = {};
  const skipped: Record<string, number> = {};
  const seen = new Set<string>();
  for (const raw of Array.isArray(items) ? items : []) {
    if (!isObj(raw)) continue;
    const res = mapApifyItem(raw, fallbackMode);
    if ("skip" in res) {
      skipped[res.skip] = (skipped[res.skip] ?? 0) + 1;
      continue;
    }
    if (seen.has(res.externalId)) continue;
    seen.add(res.externalId);
    listings.push(res);
    raws[res.externalId] = trimRaw(raw);
  }
  return { listings, raws, skipped };
}

/** "usuario~minha-tarefa", "https://console.apify.com/…/tasks/abc123" or "https://api.apify.com/v2/actor-tasks/abc123/…" → task id. */
export function apifyTaskId(input: string): string | null {
  const s = input.trim();
  const fromUrl = /(?:actor-tasks|tasks)\/([\w~.-]+)/.exec(s);
  const id = fromUrl ? fromUrl[1] : s;
  return /^[\w~][\w~.-]{2,119}$/.test(id) && !id.includes("..") ? id : null;
}
