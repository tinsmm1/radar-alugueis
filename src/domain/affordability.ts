import type { Profile } from "./profile";
import { cashPurchase, maxCashPrice } from "./purchase";

/**
 * Does this home fit the money available for a cash purchase (Perfil e trabalho)? Price plus ITBI,
 * deed and registry against the reserve. A reading for planning, with the estimates of purchase.ts.
 */
export type Fit = "cabe" | "apertado" | "nao_cabe" | "sem_dados";
export const FIT_LABEL: Record<Fit, string> = { cabe: "Cabe no dinheiro disponível", apertado: "Quase: depende de negociar", nao_cabe: "Não cabe hoje", sem_dados: "Informe o dinheiro disponível" };

export type CashFit = { fit: Fit; totalCents: number; /** Money still missing (negative: what is left over). */ gapCents: number | null; maxPriceCents: number | null };

/** Above the reserve by up to this share, a usual discount may still close the gap. */
const TIGHT = 0.05;

export const maxPriceFor = (p: Pick<Profile, "savingsCents">): number | null => (p.savingsCents ? maxCashPrice(p.savingsCents) : null);

export function cashFit(priceCents: number, p: Pick<Profile, "savingsCents">): CashFit {
  const { totalCents } = cashPurchase(priceCents);
  if (!p.savingsCents) return { fit: "sem_dados", totalCents, gapCents: null, maxPriceCents: null };
  const gapCents = totalCents - p.savingsCents;
  const fit: Fit = gapCents <= 0 ? "cabe" : gapCents <= p.savingsCents * TIGHT ? "apertado" : "nao_cabe";
  return { fit, totalCents, gapCents, maxPriceCents: maxPriceFor(p) };
}
