import type { BrokerItem } from "./broker";
import { WALK_LIMIT_M, type LocationLabel } from "./places";
import type { Nearest } from "./places-extras";
import { hasDropped, type PriceFollow } from "./price-follow";
import { normalizeText } from "./text";
import type { Condition, TrackStage } from "./tracking";

/** One card of /meus-imoveis. */
export type BoardItem = BrokerItem & {
  id: number;
  photo: string | null;
  regional: string | null;
  /** Overall grade of the offer, 0 to 100. */
  evalScore: number | null;
  salePriceM2Cents: number | null;
  status: string;
  isDemo: boolean;
  stage: TrackStage;
  rating: number | null;
  condition: Condition | null;
  note: string | null;
  discardReason: string | null;
  sentToBrokerAt: Date | null;
  updatedAt: Date;
  gymWalkM: number | null;
  nearest: Nearest | null;
  locationScore: number | null;
  locationLabel: LocationLabel | null;
  /** Position is approximate, so walking distances are too. */
  approximate: boolean;
  /** Metres to the nearest vila or favela; null = not analysed. */
  surroundingsM: number | null;
  nextVisit: { id: number; at: Date } | null;
  /** Price since he started following. */
  follow?: PriceFollow | null;
};

export type BoardFilter = { regional: string; bairro: string; areaMin: number | null; priceMax: number | null; gymOnFoot: boolean; surroundingsMin: number | null; dropped: boolean };
export const EMPTY_BOARD_FILTER: BoardFilter = { regional: "", bairro: "", areaMin: null, priceMax: null, gymOnFoot: false, surroundingsMin: null, dropped: false };

/** A limit never lets an unknown value pass: "até R$ 600 mil" hides a home without a price. */
export function matchesBoard(i: BoardItem, f: BoardFilter): boolean {
  if (f.regional && i.regional !== f.regional) return false;
  if (f.bairro && normalizeText(i.neighborhood) !== normalizeText(f.bairro)) return false;
  if (f.areaMin != null && (i.areaM2 == null || i.areaM2 < f.areaMin)) return false;
  if (f.priceMax != null && (i.salePriceCents == null || i.salePriceCents > f.priceMax * 100)) return false;
  if (f.gymOnFoot && (i.gymWalkM == null || i.gymWalkM > WALK_LIMIT_M)) return false;
  if (f.surroundingsMin != null && (i.surroundingsM == null || i.surroundingsM < f.surroundingsMin)) return false;
  if (f.dropped && !hasDropped(i.follow)) return false;
  return true;
}

export const BOARD_SORTS = { avaliacao: "Melhor nota do Radar", recentes: "Mexidos por último", localizacao: "Melhor localização", area: "Maior área", preco: "Menor preço", nota: "Minha nota" } as const;
export type BoardSort = keyof typeof BOARD_SORTS;

// Unknown values go last in both directions (Infinity − Infinity is NaN, hence the "|| 0").
const high = (a: number | null, b: number | null) => (b ?? -Infinity) - (a ?? -Infinity) || 0;
const low = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity) || 0;

const COMPARE: Record<BoardSort, (a: BoardItem, b: BoardItem) => number> = {
  avaliacao: (a, b) => high(a.evalScore, b.evalScore),
  recentes: () => 0,
  localizacao: (a, b) => high(a.locationScore, b.locationScore),
  area: (a, b) => high(a.areaM2, b.areaM2),
  preco: (a, b) => low(a.salePriceCents, b.salePriceCents),
  nota: (a, b) => high(a.rating, b.rating),
};
const byVisit = (a: BoardItem, b: BoardItem) => low(a.nextVisit?.at.getTime() ?? null, b.nextVisit?.at.getTime() ?? null);

/** Cards of one stage. Scheduled visits always come in date order; the rest follows the chosen sort. */
export function sortBoard(items: BoardItem[], stage: TrackStage, sort: BoardSort): BoardItem[] {
  const cmp = stage === "agendado" ? byVisit : COMPARE[sort];
  return [...items].sort((a, b) => cmp(a, b) || b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id);
}
