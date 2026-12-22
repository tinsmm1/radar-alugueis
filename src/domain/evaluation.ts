import { meters } from "./money";
import type { LocationFacts, RiskIndex } from "./risk";
import type { CommuteSummary } from "./commute";
import type { Negotiation } from "./negotiation";
import type { WeightKey } from "./profile";
import type { PlacesSummary } from "./places";
import type { TwoBedroomCase } from "./two-bedrooms";
import type { Condition } from "./tracking";
import { evaluatePurchase } from "./evaluation-buy";

export { comparableReliability, SUSPICIOUS_BELOW_PCT } from "./evaluation-shared";

/**
 * Critical evaluation of one offer: a 0–100 grade made of explained parts (evaluation-buy.ts; geographic risk is a
 * separate note), with strengths and points of attention. Unknown inputs score neutral and lower the
 * confidence; they are never read as good news.
 */
export type EvalInput = {
  /** Price per m² against the median of comparables: positive = below the median (%). */
  priceVsMedianPct: number | null;
  comparables: number;
  comparableScope: "bairro" | "regional" | "regional_todos" | null;
  /** Recent price drop in basis points (last 30 days), if any. */
  recentDropBp: number | null;
  /** Whether condo and IPTU are both stated. */
  costComplete: boolean | null;
  facts: LocationFacts | null;
  risk: RiskIndex | null;
  parking: number | null;
  featureCount: number;
  areaM2: number | null;
  exactLocation: boolean;
  sources: number;
  /** Commute to the owner's workplaces at their times (null/absent = no workplace configured). */
  commute?: CommuteSummary | null;
  maxCommuteMin?: number;
  /** Profile has located workplaces: a missing commute (property not located) is neutral and lowers confidence. */
  expectCommute?: boolean;
  /** Condo fee per m² against comparables: positive = below the median (%). */
  condoVsMedianPct?: number | null;
  /** Normalised weights (sum 100) from the owner's profile; absent = the defaults. */
  weights?: Record<WeightKey, number>;
  /** bedrooms, asking price and the median asking price of comparable 2-bedroom homes (≥ 5, same bairro or regional). */
  bedrooms?: number | null;
  salePriceCents?: number | null;
  twoBedMedianCents?: number | null;
  /** walking analysis (src/domain/location-score.ts), the heaviest part of the grade. */
  places?: PlacesSummary | null;
  /** state of the home, from the owner when marked, else from the listing text (src/domain/condition.ts). */
  condition?: Condition | null;
  conditionSource?: "dono" | "anuncio" | null;
  /** Negotiation plan, carried in the stored evaluation for the property page. */
  negotiation?: Negotiation | null;
};

export type Grade = "A" | "B" | "C" | "D" | "E";
export type EvalPart = { key: WeightKey; label: string; points: number; max: number };
export type CommuteBrief = { avgOneWayMin: number; worstOneWayMin: number; worstName: string; monthlyHours: number; monthlyCostCents: number; monthlyTimeCostCents: number; method: CommuteSummary["method"] };
export type Evaluation = {
  score: number;
  grade: Grade;
  label: string;
  confidence: "alta" | "media" | "baixa";
  parts: EvalPart[];
  pros: string[];
  cons: string[];
  /** Geographic risk (landslide, flood...) shown with the grade but never counted in it. */
  riskNote?: string | null;
  commute?: CommuteBrief | null;
  negotiation?: Negotiation | null;
  /** 2 bedrooms only: whether something compensates (src/domain/two-bedrooms.ts). */
  twoBedroom?: TwoBedroomCase | null;
};

export const GRADE_LABEL: Record<Grade, string> = { A: "Excelente", B: "Boa", C: "Na média", D: "Abaixo da média", E: "Fraca" };
export const CONFIDENCE_LABEL: Record<Evaluation["confidence"], string> = { alta: "Confiança alta", media: "Confiança média", baixa: "Confiança baixa" };
export const EVALUATION_NOTE =
  "Nota automática que compara o anúncio com imóveis parecidos coletados pelo Radar e resume as bases geográficas consultadas. Não é avaliação imobiliária, laudo nem vistoria.";

export function gradeOf(score: number): Grade {
  return score >= 80 ? "A" : score >= 65 ? "B" : score >= 50 ? "C" : score >= 35 ? "D" : "E";
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Geographic risk is informative only (owner decision): it never changes the grade. */
export function riskNoteOf(risk: RiskIndex | null): string | null {
  if (!risk) return null;
  const why = risk.reasons.slice(0, 2).join("; ");
  if (risk.level === "alto" || risk.level === "atencao") return `Risco geográfico ${risk.level === "alto" ? "alto" : "de atenção"}: ${why}.`;
  return risk.level === "moderado" ? `Risco geográfico moderado: ${why}.` : "Risco geográfico baixo segundo as bases consultadas (não substitui vistoria).";
}

export const commuteBrief = (c: CommuteSummary): CommuteBrief => ({
  avgOneWayMin: c.avgOneWayMin, worstOneWayMin: c.worstOneWayMin, worstName: c.worstName, monthlyHours: c.monthlyHours, monthlyCostCents: c.monthlyCostCents, monthlyTimeCostCents: c.monthlyTimeCostCents, method: c.method,
});

export function evaluate(i: EvalInput): Evaluation {
  return evaluatePurchase(i);
}

/** Parts that pulled the grade up or down the most (points above or below half of each part). */
export function drivers(e: Pick<Evaluation, "parts">): { up: EvalPart[]; down: EvalPart[] } {
  const delta = (p: EvalPart) => p.points - p.max / 2;
  const sorted = [...e.parts].sort((a, b) => delta(b) - delta(a));
  return { up: sorted.filter((p) => delta(p) >= p.max * 0.15).slice(0, 2), down: sorted.reverse().filter((p) => delta(p) <= -p.max * 0.15).slice(0, 2) };
}

/** Inputs of a neighbourhood's place grade (all measured around its centre or over its properties). */
export type PlaceInput = {
  avgRisk: number | null;
  floodPct: number | null;
  nearestTransitM: number | null;
  transitStations: number;
  supermarkets: number;
  pharmacies: number;
  hospitals: number;
  parks: number;
};

/**
 * Place grade of a neighbourhood (0–100), independent of prices: services and transport
 * within 1 km of its centre. Geographic risk is shown apart and never counted.
 */
export function placeScore(i: PlaceInput): { score: number | null; grade: Grade | null; pros: string[]; cons: string[] } {
  const pros: string[] = [];
  const cons: string[] = [];
  if (i.avgRisk == null && i.nearestTransitM == null && i.supermarkets + i.pharmacies + i.hospitals + i.parks === 0) return { score: null, grade: null, pros, cons };
  // Geographic risk stays out of the grade (owner decision); the neighbourhood page still shows it.
  let services = 0;
  if (i.nearestTransitM != null && i.nearestTransitM <= 800) {
    services += 15;
    pros.push(`Metrô ou BRT a ${meters(i.nearestTransitM)} do centro`);
  } else if (i.nearestTransitM != null && i.nearestTransitM <= 1500) services += 8;
  else cons.push("Metrô ou BRT longe do centro do bairro");
  services += Math.min(5, i.transitStations) + Math.min(10, i.supermarkets * 2) + Math.min(8, i.pharmacies) + Math.min(6, i.hospitals * 3) + Math.min(6, i.parks * 2);
  if (i.supermarkets + i.pharmacies >= 6) pros.push("Bem servido de comércio essencial");
  if (i.supermarkets === 0) cons.push("Nenhum supermercado mapeado a 1 km do centro");
  const score = clamp(Math.round(Math.min(50, services) * 2), 0, 100);
  return { score, grade: gradeOf(score), pros, cons };
}
