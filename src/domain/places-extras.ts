import type { PlacesSummary } from "./places";

/**
 * Defensive readers of the stored places summary (jsonb): `surroundings` and `noise` are
 * optional and older rows do not have them.
 */

/** Nearest vila or favela (a criterion set by the owner): a distance, never a statement about people or crime. */
export type Surroundings = { distanceM: number; name: string | null; score: number };
export const NOISE_LEVELS = ["baixo", "moderado", "alto"] as const;
export type Noise = { level: (typeof NOISE_LEVELS)[number]; road: string | null; distanceM: number | null; reason: string | null };
export const NOISE_LABEL: Record<Noise["level"], string> = { baixo: "Baixo", moderado: "Moderado", alto: "Alto" };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
type Loose = Record<string, unknown> | null | undefined;

export function surroundingsOf(summary: unknown): Surroundings | null {
  const s = (summary as { surroundings?: Loose } | null)?.surroundings;
  const distanceM = num(s?.distanceM);
  const score = num(s?.score);
  return distanceM == null || score == null ? null : { distanceM, score, name: str(s?.name) };
}

export function noiseOf(summary: unknown): Noise | null {
  const n = (summary as { noise?: Loose } | null)?.noise;
  const level = NOISE_LEVELS.find((l) => l === n?.level);
  return level ? { level, road: str(n?.road), distanceM: num(n?.distanceM), reason: str(n?.reason) } : null;
}

/** Stored jsonb → summary, or null when it does not have the expected shape. */
export function placesOf(raw: unknown): PlacesSummary | null {
  const s = raw as PlacesSummary | null;
  return s && typeof s === "object" && s.nearby && typeof s.nearby === "object" ? s : null;
}
