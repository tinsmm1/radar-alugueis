import type { Evaluation } from "./evaluation";

/**
 * The owner looks for 3+ bedrooms. A 2-bedroom apartment is only worth showing first when
 * something makes up for it: price, location or a renovated home. The stored evaluation may bring
 * the case ready (`twoBedroomCase`); older ones are read from the parts of the grade.
 */
const MIN_SCORE = 65;
/** Share of the part's points that counts as a strong point. */
const STRONG = 0.75;
const REASON: Record<string, string> = { preco: "bom preço frente a parecidos", localizacao: "ótima localização", conveniencia: "ótima localização", imovel: "imóvel em ótimo estado" };

const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []).filter((s) => s.trim());

/** Why this 2-bedroom home is worth it, or null when nothing makes up for the missing room. */
export function twoBedroomCase(evaluation: unknown): string[] | null {
  if (!evaluation || typeof evaluation !== "object") return null;
  const e = evaluation as Partial<Evaluation> & { twoBedroomCase?: unknown };
  if ("twoBedroomCase" in e) {
    const c = e.twoBedroomCase;
    if (c && typeof c === "object" && !Array.isArray(c)) {
      const { worth, reasons } = c as { worth?: unknown; reasons?: unknown };
      const list = strings(reasons);
      return worth === false || !list.length ? null : list;
    }
    const list = strings(c);
    return list.length ? list : null;
  }
  if (typeof e.score !== "number" || e.score < MIN_SCORE || !Array.isArray(e.parts)) return null;
  // The "imovel" part of the first grades measured data quality, not the state of the home: it only
  // counts next to the location part of the current grade.
  const current = e.parts.some((p) => (p?.key as string) === "localizacao");
  const reasons = e.parts.filter((p) => p && p.max > 0 && p.points / p.max >= STRONG && p.key in REASON && (p.key !== "imovel" || current)).map((p) => REASON[p.key]);
  return reasons.length ? [...new Set(reasons)] : null;
}
