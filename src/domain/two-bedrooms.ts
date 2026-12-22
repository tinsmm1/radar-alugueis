import type { LocationLabel } from "./places";
import type { Condition } from "./tracking";

/**
 * The ideal home has 3 bedrooms or more. One with 2 is only worthwhile with a compensation:
 * clearly cheaper than comparable 2-bedroom homes, an excellent location, or new/renovated.
 */
export type TwoBedroomInput = {
  /** Price per m² below the median of comparable 2-bedroom homes (%), null when unknown or not comparable. */
  belowM2Pct: number | null;
  salePriceCents: number | null;
  /** Median asking price of comparable 2-bedroom homes. */
  twoBedMedianCents: number | null;
  location: LocationLabel | null;
  condition: Condition | null;
  conditionSource: "dono" | "anuncio" | null;
};
/** Stored in the evaluation (search ranks 2-bedroom homes without compensation last). */
export type TwoBedroomCase = { worthwhile: boolean; reasons: string[]; /** 0 to 3 compensations; the advertiser's word on condition counts half. */ strength: number };

export const CHEAPER_PCT = 10;
/** From here on a low price is a warning sign, not a compensation (same limit as SUSPICIOUS_BELOW_PCT). */
const SUSPICIOUS_PCT = 35;

const cheaper = (pct: number | null) => pct != null && pct >= CHEAPER_PCT && pct < SUSPICIOUS_PCT;

export function twoBedroomCase(i: TwoBedroomInput): TwoBedroomCase {
  const reasons: string[] = [];
  let strength = 0;
  const total = i.salePriceCents != null && i.twoBedMedianCents ? ((i.twoBedMedianCents - i.salePriceCents) / i.twoBedMedianCents) * 100 : null;
  const suspicious = (i.belowM2Pct ?? 0) >= SUSPICIOUS_PCT || (total ?? 0) >= SUSPICIOUS_PCT;
  if (!suspicious && (cheaper(i.belowM2Pct) || cheaper(total))) {
    const pct = Math.max(i.belowM2Pct ?? 0, total ?? 0);
    reasons.push(`${Math.round(pct)}% mais barato que os de 2 quartos parecidos`);
    strength += 1;
  }
  if (i.location === "excelente") {
    reasons.push("localização excelente");
    strength += 1;
  }
  if (i.condition === "novo" || i.condition === "reformado") {
    const stated = i.conditionSource !== "dono";
    reasons.push(`${i.condition}${stated ? " segundo o anúncio (confira nas fotos)" : ""}`);
    strength += stated ? 0.5 : 1;
  }
  return { worthwhile: reasons.length > 0, reasons, strength };
}

/** "2 quartos que compensam: …" or why it does not. */
export function twoBedroomText(c: TwoBedroomCase, conditionKnown: boolean): string {
  if (c.worthwhile) return `2 quartos que compensam: ${c.reasons.join(", ")}.`;
  return `2 quartos sem compensação: não é mais barato, nem tem localização excelente, nem indica reforma.${conditionKnown ? "" : " Se for reformado, marque e a nota sobe."}`;
}
