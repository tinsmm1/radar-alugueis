import { meters } from "./money";

/** Bus stops as a minor location factor: close enough is enough, not necessarily on the same street. */
export const BUS_FULL_M = 600;
export const BUS_ZERO_M = 1200;
/** Points out of the 100 of the location score. */
export const BUS_MAX_POINTS = 3;
/** Street distance estimate = straight line × this factor. */
export const BUS_DETOUR = 1.3;

/** Distances are street estimates in metres; `count600` = stops within BUS_FULL_M by the same estimate; `name` = lines served. */
export type BusNear = { distanceM: number; count600: number; name: string | null };

export type BusReading = {
  /** 0 to BUS_MAX_POINTS (one decimal); null = no data, neutral: leave the factor out of the score. */
  points: number | null;
  max: number;
  within: boolean;
  text: string;
};

/** Full points up to 600 m, linear decay to 0 at 1200 m. */
export function busReading(distanceM: number | null | undefined, count600: number | null | undefined): BusReading {
  if (distanceM == null || !Number.isFinite(distanceM) || distanceM < 0) {
    return { points: null, max: BUS_MAX_POINTS, within: false, text: "Sem dados de pontos de ônibus para este local" };
  }
  const share = Math.min(1, Math.max(0, (BUS_ZERO_M - distanceM) / (BUS_ZERO_M - BUS_FULL_M)));
  const points = Math.round(share * BUS_MAX_POINTS * 10) / 10;
  const within = distanceM <= BUS_FULL_M;
  if (!within) return { points, max: BUS_MAX_POINTS, within, text: `Ponto de ônibus mais próximo a ${meters(distanceM)}, nenhum em até ${BUS_FULL_M} m` };
  const base = `Ponto de ônibus a ${meters(distanceM)}`;
  if (count600 == null) return { points, max: BUS_MAX_POINTS, within, text: base };
  const n = Math.max(1, Math.round(count600));
  return { points, max: BUS_MAX_POINTS, within, text: `${base}, ${n.toLocaleString("pt-BR")} ${n === 1 ? "ponto" : "pontos"} em até ${BUS_FULL_M} m` };
}
