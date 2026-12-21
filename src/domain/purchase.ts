/**
 * Cash purchase in Belo Horizonte: asking price, ITBI, deed and registry. Every value is a starting
 * point the owner can edit; nothing here is an official calculation nor a quote from a notary.
 */

/** ITBI in Belo Horizonte: 3%, paid by the buyer. */
export const ITBI_PCT = 3;

/**
 * Deed and registry fees in Minas Gerais are fixed amounts per price bracket, not a share of the
 * price, and change every year. Only brackets read in the official table are listed.
 */
export const FEES_YEAR = 2026;
export const FEES_SOURCE = { label: "Portaria 8.664/CGJ/2025, TJMG", url: "https://www8.tjmg.jus.br/institucional/at/pdf/cpo86642025.pdf" } as const;
/** Price above `over` up to `upTo` (cents): this much for the deed and the same again for the registry. */
const FEE_BRACKETS = [
  { over: 56_000_000, upTo: 70_000_000, eachCents: 582_670 },
  { over: 70_000_000, upTo: 84_000_000, eachCents: 613_087 },
] as const;
/** Outside the listed brackets: a rounded-up share of the price, close to what those brackets represent (0.7% to 1%). */
export const FEE_FALLBACK_PCT = 1;

export type NotaryFee = { cents: number; /** tabela = official bracket; estimativa = share of the price. */ basis: "tabela" | "estimativa" };

/** Deed, or registry, for a price (each one costs this much). */
export function notaryFee(priceCents: number): NotaryFee {
  const bracket = FEE_BRACKETS.find((b) => priceCents > b.over && priceCents <= b.upTo);
  return bracket ? { cents: bracket.eachCents, basis: "tabela" } : { cents: Math.round((priceCents * FEE_FALLBACK_PCT) / 100), basis: "estimativa" };
}

export type CashPurchase = { priceCents: number; itbiCents: number; deedCents: number; registryCents: number; totalCents: number; feeBasis: NotaryFee["basis"] };

/** Money needed to buy in cash. A value typed by the owner replaces the calculated one. */
export function cashPurchase(priceCents: number, typed: { itbiPct?: number; deedCents?: number | null; registryCents?: number | null } = {}): CashPurchase {
  const fee = notaryFee(priceCents);
  const itbiCents = Math.round((priceCents * (typed.itbiPct ?? ITBI_PCT)) / 100);
  const deedCents = typed.deedCents ?? fee.cents;
  const registryCents = typed.registryCents ?? fee.cents;
  return { priceCents, itbiCents, deedCents, registryCents, totalCents: priceCents + itbiCents + deedCents + registryCents, feeBasis: fee.basis };
}

/** Highest price whose total (with taxes and fees) fits the available money. */
export function maxCashPrice(availableCents: number): number {
  let lo = 0;
  let hi = Math.max(0, availableCents);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (cashPurchase(mid).totalCents <= availableCents) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export const PURCHASE_NOTE =
  "Estimativa para compra à vista. A Prefeitura pode calcular o ITBI sobre um valor maior que o preço. Não inclui certidões, advogado, matrícula separada da vaga, obra nem mudança. Confirme com a Prefeitura e com o cartório.";

/** Price per m² (cents/m²). */
export function pricePerM2(priceCents: number | null, areaM2: number | null): number | null {
  return priceCents == null || !areaM2 ? null : Math.round(priceCents / areaM2);
}
