import { meters } from "./money";
import type { LocationFacts, RiskIndex } from "./risk";
import type { UrbanKind } from "./layers";
import { commuteFraction, commuteNotes, type CommuteSummary } from "./commute";
import type { Negotiation } from "./negotiation";
import type { WeightKey } from "./profile";
import type { PlacesSummary } from "./places";
import type { TwoBedroomCase } from "./two-bedrooms";
import type { Condition } from "./tracking";
import { evaluatePurchase } from "./evaluation-buy";
import { priceReading, roundTo100 } from "./evaluation-shared";

export { comparableReliability, SUSPICIOUS_BELOW_PCT } from "./evaluation-shared";

/**
 * Critical evaluation of one offer in one mode: a 0–100 grade made of explained parts (rent: price
 * against comparables, running cost, convenience, the home; buy: src/domain/evaluation-buy.ts; geographic risk is a
 * separate note), with strengths and points of attention. Unknown inputs score neutral and lower the
 * confidence; they are never read as good news.
 */
export type EvalMode = "aluguel" | "compra";

export type EvalInput = {
  mode: EvalMode;
  /** Price per m² against the median of comparables: positive = below the median (%). */
  priceVsMedianPct: number | null;
  comparables: number;
  comparableScope: "bairro" | "regional" | "regional_todos" | null;
  /** Recent price drop in basis points (last 30 days), if any. */
  recentDropBp: number | null;
  /** Rent: whether the known monthly cost is complete. */
  costComplete: boolean | null;
  /** Buy: gross yield from the rent estimate (bp). */
  yieldBp: number | null;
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
  /** Buy: normalised weights (sum 100) from the owner's profile; absent = the defaults. Rent ignores them. */
  weights?: Record<WeightKey, number>;
  /** Buy: bedrooms, asking price and the median asking price of comparable 2-bedroom homes (≥ 5, same bairro or regional). */
  bedrooms?: number | null;
  salePriceCents?: number | null;
  twoBedMedianCents?: number | null;
  /** Buy: walking analysis (src/domain/location-score.ts), the heaviest part of the grade. */
  places?: PlacesSummary | null;
  /** Buy: state of the home, from the owner when marked, else from the listing text (src/domain/condition.ts). */
  condition?: Condition | null;
  conditionSource?: "dono" | "anuncio" | null;
  /** Negotiation plan, carried in the stored evaluation for the property page. */
  negotiation?: Negotiation | null;
};

export type Grade = "A" | "B" | "C" | "D" | "E";
export type EvalPart = { key: "preco" | "custos" | "rendimento" | "risco" | "conveniencia" | "deslocamento" | "imovel" | "localizacao" | "tamanho" | "quartos"; label: string; points: number; max: number };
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
  /** Buy, 2 bedrooms only: whether something compensates (src/domain/two-bedrooms.ts). */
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

const CONVENIENCE: Array<{ kinds: UrbanKind[]; within: number; points: number; label: string }> = [
  { kinds: ["metro", "estacao_onibus"], within: 800, points: 5, label: "Estação de metrô ou BRT" },
  { kinds: ["supermercado"], within: 600, points: 3, label: "Supermercado" },
  { kinds: ["farmacia"], within: 600, points: 2, label: "Farmácia" },
  { kinds: ["parque"], within: 500, points: 3, label: "Parque ou área verde" },
  { kinds: ["hospital"], within: 1500, points: 2, label: "Hospital" },
];

function nearestOf(f: LocationFacts, kinds: UrbanKind[]): number | null {
  const ds = kinds.map((k) => f.nearest[k]?.distanceM).filter((d): d is number => d != null);
  return ds.length ? Math.min(...ds) : null;
}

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
  return i.mode === "compra" ? evaluatePurchase(i) : evaluateRent(i);
}

function evaluateRent(i: EvalInput): Evaluation {
  const pros: string[] = [];
  const cons: string[] = [];
  let unknowns = 0;
  // Price against comparables (50).
  const reading = priceReading(i);
  const price = reading.points;
  unknowns += reading.unknowns;
  pros.push(...reading.pros);
  cons.push(...reading.cons);

  // Clarity of the running cost (15).
  let clarity = 5;
  if (i.costComplete === true) {
    clarity = 10;
    pros.push("Custo mensal completo conhecido (aluguel, condomínio e IPTU).");
  } else if (i.costComplete === false) {
    clarity = 3;
    cons.push("Custo mensal parcial: confirme condomínio, IPTU e taxas com o anunciante.");
  }
  if (i.condoVsMedianPct != null && i.condoVsMedianPct <= -30) cons.push(`Condomínio por m² ${Math.round(-i.condoVsMedianPct)}% acima dos parecidos: pesa no custo mensal.`);
  else if (i.condoVsMedianPct != null && i.condoVsMedianPct >= 20) pros.push(`Condomínio por m² ${Math.round(i.condoVsMedianPct)}% abaixo dos parecidos.`);

  // Convenience around the address (25).
  let conv = 7;
  if (i.facts?.coverage.osm) {
    conv = 0;
    const near: string[] = [];
    for (const c of CONVENIENCE) {
      const d = nearestOf(i.facts, c.kinds);
      if (d != null && d <= c.within) {
        conv += c.points;
        near.push(`${c.label.toLowerCase()} a ${meters(d)}`);
      }
    }
    if (near.length) pros.push(`Perto de: ${near.join(", ")}.`);
    const transit = nearestOf(i.facts, ["metro", "estacao_onibus"]);
    if (transit == null || transit > 1500) cons.push("Sem estação de metrô ou BRT a menos de 1,5 km.");
    if (near.length <= 1) cons.push("Poucos serviços essenciais mapeados por perto.");
  }

  // The home and the data about it (10).
  let home = 0;
  if (i.parking != null && i.parking > 0) home += 3;
  else if (i.parking === 0) cons.push("Sem vaga de garagem.");
  home += Math.min(3, Math.floor(i.featureCount / 2));
  if (i.areaM2 != null) home += 1;
  if (i.exactLocation) home += 2;
  else {
    unknowns++;
    cons.push("Localização aproximada: a análise usa o centro da rua ou do bairro.");
  }
  if (i.sources > 1) {
    home += 1;
    pros.push(`Anunciado em ${i.sources} fontes (dados conferidos entre elas).`);
  }

  // Commute to the owner's workplaces (only when a profile with located workplaces exists).
  let commuteF: number | null = null;
  if (!i.commute && i.expectCommute) {
    commuteF = 0.5;
    unknowns++;
    cons.push("Sem localização exata para calcular o tempo até o trabalho (conta como neutro).");
  }
  if (i.commute) {
    commuteF = commuteFraction(i.commute, i.maxCommuteMin ?? 45);
    const notes = commuteNotes(i.commute, i.maxCommuteMin ?? 45);
    pros.push(...notes.pros);
    cons.push(...notes.cons);
  }

  const w = commuteF == null ? { preco: 50, custos: 15, deslocamento: 0, servicos: 25, imovel: 10 } : { preco: 40, custos: 12, deslocamento: 20, servicos: 18, imovel: 10 };
  const keys = ["preco", "custos", "deslocamento", "servicos", "imovel"] as const;
  const maxes = roundTo100(w, keys);
  const all: EvalPart[] = [
    { key: "preco", label: "Preço frente a parecidos", points: Math.round((price / 50) * maxes.preco), max: maxes.preco },
    { key: "custos", label: "Clareza dos custos", points: Math.round((clarity / 10) * maxes.custos), max: maxes.custos },
    { key: "deslocamento", label: "Tempo até o trabalho", points: Math.round((commuteF ?? 0) * maxes.deslocamento), max: maxes.deslocamento },
    { key: "conveniencia", label: "Serviços e transporte", points: Math.round(Math.min(1, conv / 15) * maxes.servicos), max: maxes.servicos },
    { key: "imovel", label: "Imóvel e dados", points: Math.round((Math.min(10, home) / 10) * maxes.imovel), max: maxes.imovel },
  ];
  const parts = all.filter((p) => p.max > 0);
  const score = clamp(Math.round(parts.reduce((s, p) => s + p.points, 0)), 0, 100);
  const grade = gradeOf(score);
  return { score, grade, label: GRADE_LABEL[grade], confidence: unknowns === 0 ? "alta" : unknowns === 1 ? "media" : "baixa", parts, pros, cons, riskNote: riskNoteOf(i.risk), commute: i.commute ? commuteBrief(i.commute) : null, negotiation: i.negotiation ?? null };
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
