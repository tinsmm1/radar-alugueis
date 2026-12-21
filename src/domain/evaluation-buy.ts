import { commuteFraction, commuteNotes } from "./commute";
import { distanceText } from "./distance";
import { commuteBrief, GRADE_LABEL, gradeOf, riskNoteOf, type EvalInput, type EvalPart, type Evaluation } from "./evaluation";
import { priceReading, roundTo100 } from "./evaluation-shared";
import { EXCELLENT_AROUND, GOOD_AROUND, surroundingsText } from "./location-score";
import { m2 } from "./money";
import { PLACE_KIND_LABEL, WALK_LIMIT_M, type PlacesSummary } from "./places";
import { DEFAULT_WEIGHTS, WEIGHT_KEYS, WEIGHT_LABEL, type WeightKey } from "./profile";
import { CONDITION_LABEL, LARGE_AREA_M2, type Condition } from "./tracking";

/**
 * Purchase grade: location (~40) and size (~25) dominate, then price against comparables, the
 * state of the home, running costs and commute. Each reading is a 0 to 1 fraction of its weight;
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
  if (i.parking === 0) cons.push("Sem vaga de garagem.");
  if (!i.condition) {
    cons.push("Estado do imóvel desconhecido: veja as fotos e marque se é novo ou reformado.");
    return { value: null, pros, cons };
  }
  const source = i.conditionSource === "dono" ? "segundo você" : "segundo o anúncio";
  (i.condition === "precisa_reforma" ? cons : pros).push(`${CONDITION_LABEL[i.condition]}, ${source}.`);
  // The advertiser's word weighs a little less than the owner's own look.
  const known = CONDITION_VALUE[i.condition];
  const value = i.conditionSource === "dono" ? known : 0.5 + (known - 0.5) * 0.8;
  return { value: Math.max(0, value - (i.parking === 0 ? 0.2 : 0)), pros, cons };
}

function commuteReading(i: EvalInput): Reading {
  const max = i.maxCommuteMin ?? 45;
  if (i.commute) return { value: commuteFraction(i.commute, max), ...commuteNotes(i.commute, max) };
  return { value: null, pros: [], cons: i.expectCommute ? ["Sem localização exata para calcular o tempo até o trabalho (conta como neutro)."] : [] };
}

const PART_LABEL: Record<WeightKey, string> = { ...WEIGHT_LABEL, localizacao: "Localização", tamanho: "Tamanho", imovel: "Estado do imóvel" };

export function evaluatePurchase(i: EvalInput): Evaluation {
  const price = priceReading(i);
  const readings: Record<WeightKey, Reading> = {
    localizacao: locationReading(i.places),
    tamanho: sizeReading(i.areaM2),
    preco: { value: i.priceVsMedianPct == null && !i.recentDropBp ? null : price.points / 50, pros: price.pros, cons: price.cons },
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
  const score = Math.max(0, Math.min(100, parts.reduce((s, p) => s + p.points, 0)));
  const grade = gradeOf(score);
  // Confidence follows how much of the grade rests on neutral guesses (or on a suspicious price).
  const guessed = used.reduce((s, k) => s + (readings[k].value == null || (k === "preco" && price.unknowns > 0) ? maxes[k] : 0), 0);
  return {
    score, grade, label: GRADE_LABEL[grade], confidence: guessed === 0 ? "alta" : guessed <= 20 ? "media" : "baixa", parts,
    pros: used.flatMap((k) => readings[k].pros), cons: used.flatMap((k) => readings[k].cons),
    riskNote: riskNoteOf(i.risk), commute: i.commute ? commuteBrief(i.commute) : null, negotiation: i.negotiation ?? null,
  };
}
