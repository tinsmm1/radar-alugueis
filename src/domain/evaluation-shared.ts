import type { EvalInput } from "./evaluation";
import { pctBp } from "./money";

// Pieces of the grade shared by the rent and the purchase evaluation.

/** Price beyond this (% below the comparables' median) is suspicious: possible error, bad condition or scam. */
export const SUSPICIOUS_BELOW_PCT = 35;

/**
 * How much the comparison can be trusted: 5 comparables → 0.75, 10 or more → 1; a regional
 * (less specific) scope counts 15% less. The price effect is shrunk toward neutral by it.
 */
export function comparableReliability(n: number, scope: EvalInput["comparableScope"]): number {
  const base = Math.min(1, Math.max(0.5, 0.5 + n / 20));
  return Math.round(base * (scope === "bairro" || scope == null ? 1 : 0.85) * 100) / 100;
}

const SCOPE_TEXT = { bairro: "no mesmo bairro", regional: "na mesma regional", regional_todos: "na regional (todos os tipos)" } as const;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export type PriceReading = { points: number; unknowns: number; pros: string[]; cons: string[] };

/** Price per m² against comparables: 0 to 50 points, 25 when unknown. */
export function priceReading(i: Pick<EvalInput, "mode" | "priceVsMedianPct" | "comparables" | "comparableScope" | "recentDropBp">): PriceReading {
  const pros: string[] = [];
  const cons: string[] = [];
  let unknowns = 0;
  const unit = i.mode === "compra" ? "Preço por m²" : "Custo mensal por m²";
  let price = 25;
  if (i.priceVsMedianPct == null) {
    unknowns++;
    cons.push("Ainda não há imóveis comparáveis suficientes para avaliar o preço.");
  } else {
    const rel = comparableReliability(i.comparables, i.comparableScope);
    price = clamp(25 + i.priceVsMedianPct * 1.25 * rel, 0, 50);
    const where = SCOPE_TEXT[i.comparableScope ?? "regional"];
    const p = Math.abs(Math.round(i.priceVsMedianPct));
    if (i.priceVsMedianPct >= SUSPICIOUS_BELOW_PCT) {
      // Too good to be true: do not reward fully, and say why.
      price = Math.min(price, 40);
      unknowns++;
      cons.push(`${unit} ${p}% abaixo da mediana dos parecidos: muito fora do padrão. Confirme área, estado de conservação e documentação (pode ser erro no anúncio ou golpe).`);
    } else if (i.priceVsMedianPct >= 5) pros.push(`${unit} ${p}% abaixo da mediana de ${i.comparables} imóveis parecidos ${where}.`);
    else if (i.priceVsMedianPct <= -5) cons.push(`${unit} ${p}% acima da mediana de ${i.comparables} imóveis parecidos ${where}.`);
    else pros.push(`${unit} alinhado à mediana de ${i.comparables} imóveis parecidos ${where}.`);
    if (rel < 0.85) cons.push(`Comparação com poucos imóveis (${i.comparables}): o peso do preço na nota foi reduzido.`);
  }
  if (i.recentDropBp != null && i.recentDropBp >= 100) {
    price = Math.min(50, price + 4);
    pros.push(`Preço reduzido em ${pctBp(i.recentDropBp)} nos últimos 30 dias.`);
  }
  return { points: price, unknowns, pros, cons };
}

/** Integer maxima that keep the weights' proportions and add up to exactly 100. */
export function roundTo100<K extends string>(w: Record<K, number>, keys: readonly K[]): Record<K, number> {
  const sum = keys.reduce((s, k) => s + w[k], 0) || 1;
  const raw = keys.map((k) => ({ k, v: (w[k] * 100) / sum }));
  const out = Object.fromEntries(raw.map(({ k, v }) => [k, Math.floor(v)])) as Record<K, number>;
  let left = 100 - keys.reduce((s, k) => s + out[k], 0);
  for (const { k } of [...raw].sort((a, b) => (b.v % 1) - (a.v % 1))) {
    if (left <= 0) break;
    out[k]++;
    left--;
  }
  return out;
}
