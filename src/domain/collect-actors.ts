import { normalizeText } from "./text";

/**
 * Input of the known ZAP robots of the Apify store, chosen by the robot's id or name. Only fields
 * of their published input schemas are sent. Unknown robots return null here and keep the generic
 * request (actor-input.ts).
 */
type Obj = Record<string, unknown>;

/** Limits applied by the robot itself. Prices in whole reais. */
export type JobFilters = { vendaMin: number | null; vendaMax: number | null; areaMin: number | null; quartosMin: number | null; vagasMin: number | null };

/** ZAP keeps resale and new developments in separate searches; some robots cover both at once. */
export type Segment = "usados" | "lancamentos" | "todos";

export type ActorJob = {
  /** Names of the bairros as the portal writes them. */
  places: string[];
  segment: Segment;
  filters: JobFilters;
  maxItems: number;
  /** Return (and charge) only what the robot has not delivered before. */
  onlyNew: boolean;
};

export type CollectActor = {
  key: "omkar" | "ninja" | "dadocerto";
  /** Segments of a full sweep; daily runs use the first one. */
  segments: Segment[];
  /** The robot remembers what it delivered, so a daily run is charged only for the news. */
  memory: boolean;
  /** With `memory`, listings whose price changed come back too. */
  tracksPrices: boolean;
  /** The robot filters parking spaces; without it, listings with fewer are charged and dropped on import. */
  filtersParking: boolean;
  input: (job: ActorJob) => Obj;
};

const CITY = "Belo Horizonte";
const STATE = "MG";
/** Name of the robots' memory: one history shared by sweeps and daily runs. */
export const MEMORY_NAME = "radar-bh-venda";

/** Integer filters under the robot's names; unset ones are left out. */
function limits(f: JobFilters, names: { bedrooms: number; parking?: string }): Obj {
  const out: Obj = {};
  if (f.vendaMin) out.minPrice = Math.round(f.vendaMin);
  if (f.vendaMax) out.maxPrice = Math.round(f.vendaMax);
  if (f.quartosMin) out.minBedrooms = Math.min(names.bedrooms, f.quartosMin);
  if (f.areaMin) out.minArea = Math.round(f.areaMin);
  if (f.vagasMin && names.parking) out[names.parking] = f.vagasMin;
  return out;
}

const omkar: CollectActor = {
  key: "omkar",
  segments: ["usados", "lancamentos"],
  memory: true,
  tracksPrices: true,
  filtersParking: true,
  input: (job) => ({
    locations: job.places.map((p) => `${p}, ${CITY}`),
    business: "sale",
    listingType: job.segment === "lancamentos" ? "new_development" : "used",
    propertyTypes: ["apartment", "penthouse"],
    sortBy: "newest",
    ...limits(job.filters, { bedrooms: 20, parking: "minParking" }),
    // Counts what is read, not what is charged: the run's own caps bound the cost.
    maxResultsPerSearch: 100_000,
    splitLargeSearches: true,
    includeDetails: false,
    includePriceInsights: false,
    onlyNewListings: job.onlyNew,
    monitorName: MEMORY_NAME,
  }),
};

const ninja: CollectActor = {
  key: "ninja",
  segments: ["todos"],
  memory: false,
  tracksPrices: false,
  filtersParking: false,
  input: (job) => ({
    city: CITY,
    state: STATE,
    business: "SALE",
    neighborhoods: job.places,
    propertyTypes: ["APARTMENT", "PENTHOUSE"],
    listingType: "ALL",
    sort: "newest",
    ...limits(job.filters, { bedrooms: 4 }),
    maxItems: job.maxItems,
    includeDescription: true,
  }),
};

const dadocerto: CollectActor = {
  key: "dadocerto",
  segments: ["todos"],
  memory: true,
  tracksPrices: false,
  filtersParking: true,
  input: (job) => ({
    state: STATE,
    city: CITY,
    locations: job.places.map((p) => `${p}, ${CITY}`),
    transaction: "sale",
    listingKind: "all",
    propertyTypes: ["apartment", "penthouse"],
    sortBy: "newest",
    ...limits(job.filters, { bedrooms: 20, parking: "minParkingSpaces" }),
    maxResults: job.maxItems,
    enrichDetails: false,
    splitLargeSearches: true,
    onlyNewListings: job.onlyNew,
    stateKey: MEMORY_NAME,
  }),
};

/** Robot by "usuario/nome" (or "usuario~nome"); null for the ones without an adapter. */
export function collectActor(username: string | null | undefined, name: string | null | undefined): CollectActor | null {
  const slug = `${username ?? ""}/${name ?? ""}`.toLowerCase().replace("~", "/");
  switch (slug) {
    case "omkar-cloud/zap-imoveis-scraper":
      return omkar;
    case "ninja.dev/zap-imoveis-scraper":
      return ninja;
    case "dadocerto/zap-imoveis-scraper":
      return dadocerto;
    default:
      return null;
  }
}

const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** Charge events of options the adapters never turn on: they must not inflate the price per listing. */
const OPTIONAL_EVENT = /detail|insight|enrich/i;

/** `pricingInfos` without the optional add-ons (kept as they are when nothing else would be left). */
export function basePricing(pricingInfos: unknown): unknown {
  if (!Array.isArray(pricingInfos)) return pricingInfos;
  return pricingInfos.map((info) => {
    if (!isObj(info) || !isObj(info.pricingPerEvent) || !isObj(info.pricingPerEvent.actorChargeEvents)) return info;
    const entries = Object.entries(info.pricingPerEvent.actorChargeEvents);
    const kept = entries.filter(([name]) => !OPTIONAL_EVENT.test(name));
    return kept.some(([name]) => !/start/i.test(name)) ? { ...info, pricingPerEvent: { ...info.pricingPerEvent, actorChargeEvents: Object.fromEntries(kept) } } : info;
  });
}

/** Bairro searched by a returned row: "Buritis, Belo Horizonte" (omkar's `search_input`) → "buritis". */
export function searchedPlace(item: unknown): string | null {
  const s = isObj(item) && typeof item.search_input === "string" ? item.search_input : null;
  return s && !/^https?:/i.test(s) ? normalizeText(s.split(",")[0]) || null : null;
}
