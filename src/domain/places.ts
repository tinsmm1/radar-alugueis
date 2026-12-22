/** Everyday places on foot. Gyms are the owner's top priority. Shared contract of the walking analysis. */
export const PLACE_KINDS = ["academia", "supermercado", "drogaria", "shopping"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export const PLACE_KIND_LABEL: Record<PlaceKind, string> = { academia: "Academia", supermercado: "Supermercado", drogaria: "Drogaria", shopping: "Shopping" };

/** "Dá para ir a pé": at most this many metres along the streets, not in a straight line. */
export const WALK_LIMIT_M = 600;

export type NearbyPlace = {
  id: number;
  name: string;
  brand: string | null;
  address: string | null;
  lat: number;
  lng: number;
  /** Metres on foot along the streets. */
  walkM: number;
  walkMin: number;
  /** rota = measured on the street network; estimativa = straight line × detour factor. */
  method: "rota" | "estimativa";
  /** Gyms: tier chosen by the owner or by the chain (src/domain/gyms.ts). */
  tier?: "rede" | "rede_local" | "independente";
  /** The place itself is only roughly located (about 50 m), from its address. */
  estimated?: boolean;
};

export type LocationLabel = "excelente" | "boa" | "regular" | "fraca";

/** Size of a vila/favela area; the parts of an aglomerado count together. */
export type AreaSize = "pequena" | "média" | "grande";

/** The vila/favela outline that weighs most from here: the owner's own criterion, not a safety statistic. */
export type Surroundings = {
  /** Straight-line metres to its nearest edge (0 inside). */
  distanceM: number;
  name: string;
  size: AreaSize;
  /** 0 to 100, rising with the distance (src/domain/location-score.ts SURROUNDINGS). */
  score: number;
};

export type NoiseLevel = "baixo" | "moderado" | "alto";
/** Street noise estimated from the road type and the floor (src/domain/noise.ts); never a measurement. */
export type Noise = { level: NoiseLevel; road: string | null; distanceM: number; reason: string; /** 0 (noisy) to 100 (quiet). */ score: number };

/** Nearest bus stop; metres are the straight line plus the detour factor, not a measured route. */
export type BusStops = { distanceM: number; name: string | null; /** Stops within 600 m. */ count600: number };

export type PlacesSummary = {
  /** Nearest first, up to 5 per kind; places beyond WALK_LIMIT_M are kept so the owner sees how far they are. */
  nearby: Record<PlaceKind, NearbyPlace[]>;
  /** 0 to 100; null when the property has no trustworthy position. */
  score: number | null;
  label: LocationLabel | null;
  /** The property's position is only the bairro or an approximate point: distances are not reliable. */
  approximate: boolean;
  /** The source rounds the position (about 70 m off): the point is the street, not the building. */
  byStreet?: boolean;
  /** Some walks are still estimates because the route service has not answered yet; they are replaced later. */
  routesPending?: boolean;
  /** Null (or absent in older rows) when approximate or without the layer: neutral, never good news. */
  surroundings?: Surroundings | null;
  /** Null (or absent) when approximate or without road data: neutral. */
  noise?: Noise | null;
  /** Null (or absent) when approximate or without bus stop data: neutral. */
  bus?: BusStops | null;
};
