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
};

export type LocationLabel = "excelente" | "boa" | "regular" | "fraca";

export type PlacesSummary = {
  /** Nearest first, up to 5 per kind; places beyond WALK_LIMIT_M are kept so the owner sees how far they are. */
  nearby: Record<PlaceKind, NearbyPlace[]>;
  /** 0 to 100; null when the property has no trustworthy position. */
  score: number | null;
  label: LocationLabel | null;
  /** The property's position is only the bairro or an approximate point: distances are not reliable. */
  approximate: boolean;
};
