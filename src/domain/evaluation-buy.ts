import { commuteFraction, commuteNotes } from "./commute";
import { distanceText } from "./distance";
import { commuteBrief, GRADE_LABEL, gradeOf, riskNoteOf, type EvalInput, type EvalPart, type Evaluation } from "./evaluation";
import { priceReading, roundTo100 } from "./evaluation-shared";
import { EXCELLENT_AROUND, GOOD_AROUND, surroundingsText } from "./location-score";
import { m2 } from "./money";
import { PLACE_KIND_LABEL, WALK_LIMIT_M, type PlacesSummary } from "./places";
import { DEFAULT_WEIGHTS, WEIGHT_KEYS, WEIGHT_LABEL, type WeightKey } from "./profile";
import { twoBedroomCase, twoBedroomText, type TwoBedroomCase } from "./two-bedrooms";
import { CONDITION_LABEL, LARGE_AREA_M2, type Condition } from "./tracking";

/**
 * Purchase grade: location (~40) and size (~20) dominate, then price against comparables,
 * bedrooms, the state of the home, commute and running costs. Fewer than 2 parking spaces, or 2
 * bedrooms without a compensation, cap it at C. Each reading is a 0 to 1 fraction of its weight;
 * null means unknown: half the points and lower confidence.
 */
type Reading = { value: number | null; pros: string[]; cons: string[] };

function locationReading(p: PlacesSummary | null | undefined): Reading {
  const pros: string[] = [];
  const cons: string[] = [];
  if (!p || p.score == null) {
    cons.push(p && !p.approximate ? "Sem locais cadastrados nesta área: a localização conta como neutra." : "Posição aproximada ou ainda não analisada: a localização a pé conta como neutra.");
    return { value: null, pros, cons };
  }
  const gym = p.nearby.academia[0];
  if (gym) (gym.walkM <= WALK_LIMIT_M ? pros : cons).push(`Academia mais próxima (${gym.name}) a ${distanceText(gym.walkM)} a pé, ${gym.walkMin} min.`);
  else cons.push("Nenhuma academia cadastrada a até 3 km.");
  const onFoot = (["supermercado", "drogaria", "shopping"] as const).flatMap((k) => {
    const near = p.nearby[k][0];
    return near && near.walkM <= WALK_LIMIT_M ? [`${PLACE_KIND_LABEL[k].toLowerCase()} a ${distanceText(near.walkM)}`] : [];
  });
  if (onFoot.length) pros.push(`Também a pé: ${onFoot.join(", ")}.`);
  for (const k of ["supermercado", "drogaria"] as const) if (!p.nearby[k][0] || p.nearby[k][0].walkM > WALK_LIMIT_M) cons.push(`${PLACE_KIND_LABEL[k]} fora do alcance a pé (${WALK_LIMIT_M} m).`);
  const s = p.surroundings;
  if (s && s.score >= EXCELLENT_AROUND) pros.push(`Entorno: ${surroundingsText(s)}.`);
  else if (s && s.score < GOOD_AROUND) cons.push(`Entorno: ${surroundingsText(s)} (pesa pelo seu critério de distância).`);
  if (p.noise) (p.noise.level === "baixo" ? pros : cons).push(`Barulho estimado: ${p.noise.reason}.`);
  return { value: p.score / 100, pros, cons };
}

/** 50 m² or less is low, 90 m² is good, and it keeps rising to 130 m². */
export function sizeFraction(area: number): number {
  if (area <= 50) return 0.1;
  if (area <= LARGE_AREA_M2) return 0.1 + ((area - 50) / (LARGE_AREA_M2 - 50)) * 0.65;
  return Math.min(1, 0.75 + ((area - LARGE_AREA_M2) / 40) * 0.25);
}

function sizeReading(area: number | null): Reading {
  if (area == null) return { value: null, pros: [], cons: ["Área não informada: o tamanho conta como neutro."] };
  const pros = area > LARGE_AREA_M2 ? [`Apartamento grande: ${m2(area)}.`] : [];
  const cons = area < 70 ? [`Área menor que o desejado: ${m2(area)}.`] : [];
  return { value: sizeFraction(area), pros, cons };
}

/** Three bedrooms or more are the ideal; two need a compensation and rise from 2 to 7 points in 10 with it. */
function bedroomsReading(i: EvalInput, two: TwoBedroomCase | null): Reading {
  const n = i.bedrooms;
  if (n == null) return { value: null, pros: [], cons: ["Número de quartos não informado: conta como neutro."] };
  if (n < 2) return { value: 0, pros: [], cons: ["Menos de 2 quartos, abaixo do mínimo."] };
  if (two) {
    const text = twoBedroomText(two, i.condition != null);
    return { value: 0.2 + (0.5 * two.strength) / 3, pros: two.worthwhile ? [text] : [], cons: two.worthwhile ? [] : [text] };
  }
  const bargain = i.salePriceCents != null && i.twoBedMedianCents != null && i.salePriceCents <= i.twoBedMedianCents;
  return { value: 1, pros: [`${n} quartos${bargain ? " pelo preço de 2" : ""}.`], cons: [] };
}

/** The owner needs this many parking spaces; fewer never grade above C. */
const MIN_PARKING = 2;
/** Highest score of grade C. */
const CAP_C = 64;
function parkingCon(parking: number | null): string | null {
  if (parking == null) return "Vagas não informadas: confirme as vagas (o mínimo é 2).";
  if (parking >= MIN_PARKING) return null;
  return `${parking === 0 ? "Sem vaga de garagem" : "Só 1 vaga"}: o mínimo é 2, então a nota não passa de C.`;
}

/** Condo against comparables; unknown when the listing omits it. */
function costReading(i: EvalInput): Reading {
  const pros: string[] = [];
  const cons: string[] = [];
  const v = i.condoVsMedianPct;
  if (i.costComplete === false) cons.push("Condomínio ou IPTU não informado: confirme com o corretor.");
  if (v != null && v <= -30) cons.push(`Condomínio por m² ${Math.round(-v)}% acima dos parecidos: pesa no custo mensal.`);
  else if (v != null && v >= 20) pros.push(`Condomínio por m² ${Math.round(v)}% abaixo dos parecidos.`);
  return { value: v == null ? null : Math.max(0, Math.min(1, 0.5 + v / 60)), pros, cons };
}

const CONDITION_VALUE: Record<Condition, number> = { novo: 1, reformado: 0.95, conservado: 0.6, precisa_reforma: 0.1 };

function homeReading(i: EvalInput): Reading {
  const pros: string[] = [];
  const cons: string[] = [];
  if (!i.condition) {
    cons.push("Estado do imóvel desconhecido: veja as fotos e marque se é novo ou reformado.");
    return { value: null, pros, cons };
  }
  const source = i.conditionSource === "dono" ? "segundo você" : "segundo o anúncio";
  (i.condition === "precisa_reforma" ? cons : pros).push(`${CONDITION_LABEL[i.condition]}, ${source}.`);
  // The advertiser's word weighs a little less than the owner's own look.
  const known = CONDITION_VALUE[i.condition];
  return { value: i.conditionSource === "dono" ? known : 0.5 + (known - 0.5) * 0.8, pros, cons };
}

function commuteReading(i: EvalInput): Reading {
  const max = i.maxCommuteMin ?? 45;
  if (i.commute) return { value: commuteFraction(i.commute, max), ...commuteNotes(i.commute, max) };
  return { value: null, pros: [], cons: i.expectCommute ? ["Sem localização exata para calcular o tempo até o trabalho (conta como neutro)."] : [] };
}

const PART_LABEL: Record<WeightKey, string> = { ...WEIGHT_LABEL, localizacao: "Localização", tamanho: "Tamanho", quartos: "Quartos", imovel: "Estado do imóvel" };

export function evaluatePurchase(i: EvalInput): Evaluation {
  const price = priceReading(i);
  // Comparables share the bedroom count, except in the widest scope.
  const belowM2Pct = i.comparableScope === "regional_todos" ? null : i.priceVsMedianPct;
  const two = i.bedrooms === 2
    ? twoBedroomCase({ belowM2Pct, salePriceCents: i.salePriceCents ?? null, twoBedMedianCents: i.twoBedMedianCents ?? null, location: i.places?.label ?? null, condition: i.condition ?? null, conditionSource: i.conditionSource ?? null })
    : null;
  const readings: Record<WeightKey, Reading> = {
    localizacao: locationReading(i.places),
    tamanho: sizeReading(i.areaM2),
    preco: { value: i.priceVsMedianPct == null && !i.recentDropBp ? null : price.points / 50, pros: price.pros, cons: price.cons },
    quartos: bedroomsReading(i, two),
    imovel: homeReading(i),
    custos: costReading(i),
    deslocamento: commuteReading(i),
  };
  const weights = { ...(i.weights ?? DEFAULT_WEIGHTS) };
  // Without workplaces the commute is not a criterion at all.
  if (!i.commute && !i.expectCommute) weights.deslocamento = 0;
  const maxes = roundTo100(weights, WEIGHT_KEYS);
  const used = WEIGHT_KEYS.filter((k) => maxes[k] > 0);
  const parts: EvalPart[] = used.map((k) => ({ key: k, label: PART_LABEL[k], points: Math.round((readings[k].value ?? 0.5) * maxes[k]), max: maxes[k] }));
  const parking = parkingCon(i.parking);
  const cap = (i.parking != null && i.parking < MIN_PARKING) || (two && !two.worthwhile) ? CAP_C : 100;
  const score = Math.max(0, Math.min(cap, parts.reduce((s, p) => s + p.points, 0)));
  const grade = gradeOf(score);
  // Confidence follows how much of the grade rests on neutral guesses (or on a suspicious price).
  const guessed = used.reduce((s, k) => s + (readings[k].value == null || (k === "preco" && price.unknowns > 0) ? maxes[k] : 0), 0);
  return {
    score, grade, label: GRADE_LABEL[grade], confidence: guessed === 0 ? "alta" : guessed <= 20 ? "media" : "baixa", parts,
    pros: used.flatMap((k) => readings[k].pros), cons: [...(parking ? [parking] : []), ...used.flatMap((k) => readings[k].cons)],
    riskNote: riskNoteOf(i.risk), commute: i.commute ? commuteBrief(i.commute) : null, negotiation: i.negotiation ?? null, twoBedroom: two,
  };
}
