import { BUS_FULL_M, BUS_ZERO_M } from "./bus";
import { distanceText } from "./distance";
import { GYM_TIER, gymTier } from "./gyms";
import { WALK_LIMIT_M, type LocationLabel, type AreaSize, type BusStops, type NearbyPlace, type Noise, type PlacesSummary, type Surroundings } from "./places";

/**
 * Location score (0 to 100), points agreed with the owner: the gym on foot and the entorno
 * (distance to the vila/favela outline that weighs most) dominate; supermarket, drugstore, mall or second
 * gym, street noise and bus stop complete it. The entorno is the owner's own criterion, measured
 * from public outlines; it is not a crime statistic. Without a trustworthy position there is no
 * score; an unknown entorno, noise or bus stop scores half of its points.
 */
export const POINTS = { academia: 35, entorno: 35, supermercado: 10, drogaria: 8, extra: 6, barulho: 3, onibus: 3 } as const;

/**
 * Entorno thresholds in one place (calibrated with the owner): only the really large areas weigh in
 * full. `worst` is the score right beside an area, `zeroM` the distance up to which it holds and
 * `fullM` where the area stops counting. Small enclaves (under 1 ha) never count.
 */
export const SURROUNDINGS: Record<AreaSize, { belowM2: number; zeroM: number; fullM: number; worst: number }> = {
  pequena: { belowM2: 10_000, zeroM: 0, fullM: 0, worst: 100 },
  média: { belowM2: 100_000, zeroM: 100, fullM: 300, worst: 75 },
  grande: { belowM2: Infinity, zeroM: 100, fullM: 500, worst: 0 },
};
/** Minimum entorno score for the labels "excelente" and "boa". */
export const EXCELLENT_AROUND = 60;
export const GOOD_AROUND = 25;

/** Full points within `full` metres on foot, falling to 0 at `zero`. */
const REACH = {
  academia: { full: WALK_LIMIT_M, zero: 1500 },
  supermercado: { full: WALK_LIMIT_M, zero: 1200 },
  drogaria: { full: WALK_LIMIT_M, zero: 1200 },
  shopping: { full: 1000, zero: 2000 },
  onibus: { full: BUS_FULL_M, zero: BUS_ZERO_M },
} as const;
/** 0 to 1. */
const reach = (m: number, r: { full: number; zero: number }) => (m === Infinity ? 0 : Math.max(0, Math.min(1, (r.zero - m) / (r.zero - r.full))));
const nearestM = (list: readonly NearbyPlace[]) => (list.length ? Math.min(...list.map((p) => p.walkM)) : Infinity);

/** Tier × distance of one gym, 0 to 1: a farther chain can be worth more than a nearer independent. */
export const gymValue = (g: NearbyPlace) => GYM_TIER[gymTier(g)].factor * reach(g.walkM, REACH.academia);

/** Points of the places on foot. */
export function servicesPoints(nearby: PlacesSummary["nearby"]): number {
  const part = (kind: "supermercado" | "drogaria") => POINTS[kind] * reach(nearestM(nearby[kind]), REACH[kind]);
  // The extra: a mall within reach or a second gym on foot.
  const extra = nearby.academia.filter((g) => g.walkM <= WALK_LIMIT_M).length >= 2 ? 1 : reach(nearestM(nearby.shopping), REACH.shopping);
  return POINTS.academia * Math.max(0, ...nearby.academia.map(gymValue)) + part("supermercado") + part("drogaria") + POINTS.extra * extra;
}

/** Size class of an area; anything that belongs to an aglomerado is large. */
export function sizeOfArea(areaM2: number, grouped: boolean): AreaSize {
  if (grouped || areaM2 >= SURROUNDINGS.média.belowM2) return "grande";
  return areaM2 < SURROUNDINGS.pequena.belowM2 ? "pequena" : "média";
}

export function surroundingsScore(distanceM: number, size: AreaSize): number {
  const { zeroM, fullM, worst } = SURROUNDINGS[size];
  if (distanceM >= fullM) return 100;
  return Math.round(worst + (100 - worst) * Math.max(0, (distanceM - zeroM) / (fullM - zeroM)));
}

/** The area with the lowest score decides (the nearest one on a tie); small enclaves only when there is nothing else. */
export function decisiveArea(areas: ReadonlyArray<Omit<Surroundings, "score">>): Surroundings | null {
  const relevant = areas.filter((a) => a.size !== "pequena");
  const scored = (relevant.length ? relevant : areas).map((a) => ({ distanceM: a.distanceM, name: a.name, size: a.size, score: surroundingsScore(a.distanceM, a.size) }));
  return scored.sort((a, b) => a.score - b.score || a.distanceM - b.distanceM)[0] ?? null;
}

function labelOf(score: number, nearby: PlacesSummary["nearby"], around: Surroundings | null): LocationLabel {
  const gym = nearestM(nearby.academia);
  const chain = nearestM(nearby.academia.filter((g) => gymTier(g) === "rede"));
  const essentials = [chain, nearestM(nearby.supermercado), nearestM(nearby.drogaria)].every((m) => m <= WALK_LIMIT_M);
  if (essentials && around && around.score >= EXCELLENT_AROUND) return "excelente";
  if (score >= 60 && gym <= 900 && (!around || around.score >= GOOD_AROUND)) return "boa";
  return score >= 35 ? "regular" : "fraca";
}

export type Around = { surroundings: Surroundings | null; noise: Noise | null; bus: BusStops | null };
export const NO_AROUND: Around = { surroundings: null, noise: null, bus: null };

/**
 * The stored summary. `approximate` (bairro centre or hidden address) gives no score, label,
 * entorno, noise or bus stop; no place of any kind nearby means the base does not cover the area,
 * also without score. An unknown entorno never reaches "excelente".
 */
export function summarisePlaces(nearby: PlacesSummary["nearby"], around: Around, approximate: boolean): PlacesSummary {
  if (approximate) return { nearby, score: null, label: null, approximate, ...NO_AROUND };
  if (!Object.values(nearby).some((l) => l.length > 0)) return { nearby, score: null, label: null, approximate, ...around };
  const { surroundings, noise, bus } = around;
  const score = Math.round(
    servicesPoints(nearby) + (POINTS.entorno * (surroundings?.score ?? 50)) / 100 + (POINTS.barulho * (noise?.score ?? 50)) / 100 + POINTS.onibus * (bus ? reach(bus.distanceM, REACH.onibus) : 0.5),
  );
  return { nearby, score, label: labelOf(score, nearby, surroundings), approximate, ...around };
}

/** Positions good enough to measure distances: the address itself or its street. */
export const trustworthyPosition = (precision: string | null | undefined) => precision === "exata" || precision === "rua";

export const LOCATION_LABEL: Record<LocationLabel, string> = { excelente: "Localização excelente", boa: "Localização boa", regular: "Localização regular", fraca: "Localização fraca" };
export const SURROUNDINGS_NOTE =
  "Distância em linha reta até o contorno da vila ou favela que mais pesa aqui, por proximidade e tamanho (contornos da PBH). É um critério pessoal de escolha, não uma estatística de segurança.";

/** "320 m de Barragem Santa Lúcia (área grande)". */
export function surroundingsText(s: Pick<Surroundings, "distanceM" | "name" | "size">): string {
  const size = `(área ${s.size})`;
  return s.distanceM === 0 ? `Dentro do contorno de ${s.name} ${size}` : `${distanceText(s.distanceM)} de ${s.name} ${size}`;
}
