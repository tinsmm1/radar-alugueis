import { brl, m2, meters, num } from "./money";
import type { NearbyPlace } from "./places";
import type { Noise, Surroundings } from "./places-extras";
import type { Condition, TrackStage } from "./tracking";

export type EvStatus = "carregador" | "preparo" | "viavel" | "inviavel";
export const EV_LABEL: Record<EvStatus, string> = { carregador: "Tem carregador", preparo: "Preparado", viavel: "Viável (visita)", inviavel: "Inviável (visita)" };

/** One column of /comparar (purchase). Unknown values are null, never zero. */
export type CompareItem = {
  id: number; title: string; photo: string | null; url: string | null; isDemo: boolean; status: string;
  neighborhood: string | null; regional: string | null;
  salePriceCents: number | null; salePriceM2Cents: number | null; condoCents: number | null; iptuMonthlyCents: number | null;
  areaM2: number | null; bedrooms: number | null; suites: number | null; bathrooms: number | null; parking: number | null;
  /** The owner's floor when confirmed, else the listing's; 0 = ground floor. */
  floor: number | null;
  /** Walking analysis ran for this property (so "no gym" is a fact, not a gap). */
  placesKnown: boolean;
  approximate: boolean;
  gym: NearbyPlace | null; market: NearbyPlace | null; drugstore: NearbyPlace | null; mall: NearbyPlace | null;
  locationScore: number | null;
  surroundings: Surroundings | null;
  noise: Noise | null;
  commuteMinutes: number | null;
  ev: EvStatus | null;
  grade: number | null;
  stage: TrackStage | null; condition: Condition | null; rating: number | null; note: string | null;
  lastVisit: { at: Date; rating: number | null; comment: string | null } | null;
};

export type FixedCost = { cents: number | null; partial: boolean };
/** Condo + IPTU per month; partial when one of them is missing, unknown when both are. */
export function fixedMonthly(i: Pick<CompareItem, "condoCents" | "iptuMonthlyCents">): FixedCost {
  if (i.condoCents == null && i.iptuMonthlyCents == null) return { cents: null, partial: true };
  return { cents: (i.condoCents ?? 0) + (i.iptuMonthlyCents ?? 0), partial: i.condoCents == null || i.iptuMonthlyCents == null };
}
/** A partial cost would look cheap only for lack of data, so it never competes. */
export const comparableFixed = (i: CompareItem): number | null => (fixedMonthly(i).partial ? null : fixedMonthly(i).cents);

/** Best value of a row; null when fewer than two are known or all are equal. */
export function bestValue(values: Array<number | null>, best: "min" | "max"): number | null {
  const known = values.filter((v): v is number => v != null);
  if (new Set(known).size < 2) return null;
  return best === "min" ? Math.min(...known) : Math.max(...known);
}

export const CONDITION_RANK: Record<Condition, number> = { precisa_reforma: 0, conservado: 1.5, reformado: 2.5, novo: 3 };
export const EV_RANK: Record<EvStatus, number> = { inviavel: 0, viavel: 1, preparo: 1.5, carregador: 2 };
/** Counted distance when the analysis found no gym at all in its search radius. */
const NO_GYM_M = 2_000;

type Criterion = {
  weight: number;
  /** Difference that counts as one full step. `relative`: as a fraction of the others' mean. */
  step: number;
  relative?: boolean;
  best: "min" | "max";
  value: (i: CompareItem) => number | null;
  text: (i: CompareItem, better: boolean, diff: number, others: string) => string;
};

const pct = (d: number) => `${num(d * 100, 0)}%`;
const myRating = (i: CompareItem) => i.rating ?? i.lastVisit?.rating ?? null;

/** Owner's priorities: location and size dominate, then price; commute barely counts. */
const CRITERIA: Criterion[] = [
  { weight: 3, step: 15, best: "max", value: (i) => i.locationScore, text: (i, ok, _d, o) => `Localização ${ok ? "melhor" : "mais fraca"} que ${o} (nota ${i.locationScore})` },
  {
    weight: 3, step: 300, best: "min", value: (i) => i.gym?.walkM ?? (i.placesKnown ? NO_GYM_M : null),
    text: (i, ok) => (i.gym ? `Academia ${ok ? "mais perto" : "mais longe"}: ${i.gym.name} a ${meters(i.gym.walkM)} a pé` : "Nenhuma academia encontrada por perto"),
  },
  { weight: 3, step: 20, best: "max", value: (i) => i.areaM2, text: (i, ok, d, o) => `${m2(Math.round(d))} ${ok ? "maior" : "menor"} que ${o} (${m2(i.areaM2)})` },
  { weight: 2, step: 25, best: "max", value: (i) => i.surroundings?.score ?? null, text: (i, ok) => `Entorno: ${meters(i.surroundings?.distanceM)} até a vila ou favela que mais pesa, ${ok ? "mais distante" : "mais perto"} que na comparação` },
  { weight: 2, step: 0.12, relative: true, best: "min", value: (i) => i.salePriceM2Cents, text: (i, ok, d, o) => `Preço por m² ${pct(d)} ${ok ? "menor" : "maior"} que ${o} (${brl(i.salePriceM2Cents)})` },
  { weight: 1.5, step: 0.12, relative: true, best: "min", value: (i) => i.salePriceCents, text: (i, ok, d, o) => `Preço ${pct(d)} ${ok ? "menor" : "maior"} que ${o} (${brl(i.salePriceCents)})` },
  { weight: 1, step: 0.3, relative: true, best: "min", value: comparableFixed, text: (i, ok, _d, o) => `Condomínio e IPTU ${ok ? "menores" : "maiores"} que ${o} (${brl(comparableFixed(i))}/mês)` },
  { weight: 1.5, step: 1, best: "max", value: (i) => (i.condition ? CONDITION_RANK[i.condition] : null), text: (i, ok, _d, o) => (i.condition === "precisa_reforma" ? "Precisa de reforma" : `Estado de conservação ${ok ? "melhor" : "pior"} que ${o}`) },
  { weight: 1.5, step: 1, best: "max", value: (i) => (i.ev ? EV_RANK[i.ev] : null), text: (i, ok) => (i.ev === "inviavel" ? "Carregador elétrico inviável na garagem" : `Situação ${ok ? "melhor" : "mais fraca"} para carregador elétrico`) },
  { weight: 1, step: 1, best: "max", value: (i) => i.parking, text: (i, ok) => (i.parking === 0 ? "Sem vaga de garagem" : `${ok ? "Mais" : "Menos"} vagas de garagem (${i.parking})`) },
  { weight: 1.5, step: 1.5, best: "max", value: myRating, text: (i, ok) => `Sua nota é ${ok ? "maior" : "menor"} (${myRating(i)} de 5)` },
  { weight: 0.3, step: 15, best: "min", value: (i) => i.commuteMinutes, text: (i, ok) => `Trajeto ao trabalho ${ok ? "mais curto" : "mais longo"} (${i.commuteMinutes} min)` },
];

export type CompareSummary = { id: number; strength: string | null; weakness: string | null };
/** Below this weighted advantage a difference is noise and is not reported. */
const MIN_GAP = 0.25;

/** Biggest strength and weakness of each property against the mean of the others with that data. */
export function compareSummary(items: CompareItem[]): CompareSummary[] {
  const others = items.length === 2 ? "o outro" : "a média dos outros";
  return items.map((item) => {
    let up: { gap: number; text: string | null } = { gap: MIN_GAP, text: null };
    let down: { gap: number; text: string | null } = { gap: MIN_GAP, text: null };
    for (const c of CRITERIA) {
      const mine = c.value(item);
      const rest = items.filter((o) => o.id !== item.id).map(c.value).filter((v): v is number => v != null);
      if (mine == null || !rest.length) continue;
      const mean = rest.reduce((s, v) => s + v, 0) / rest.length;
      const diff = c.relative ? (mean ? (mine - mean) / mean : 0) : mine - mean;
      // Capped so one extreme value does not hide every other criterion.
      const gap = Math.min(3, Math.abs(diff) / c.step) * c.weight;
      const better = c.best === "max" ? diff > 0 : diff < 0;
      if (better && gap > up.gap) up = { gap, text: c.text(item, true, Math.abs(diff), others) };
      if (!better && gap > down.gap) down = { gap, text: c.text(item, false, Math.abs(diff), others) };
    }
    return { id: item.id, strength: up.text, weakness: down.text };
  });
}
