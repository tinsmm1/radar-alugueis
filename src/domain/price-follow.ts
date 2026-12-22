/**
 * Price follow-up of the homes the owner keeps (ZAP favourites, added links, hearts): change since
 * he started following, the text of a drop notice and how old the last price check is. Pure.
 */
import { brl, pctBp } from "./money";
import { dayKey } from "./visits";

/** One observed price; the same ad brought by two sources shares its `ad`. */
export type PriceObservation = { ad: string; at: Date; cents: number | null };

/** Lowest offer known at `when`: each ad counts with its latest price until then. Nothing until then → the first ones seen. */
export function priceAt(points: PriceObservation[], when: Date): number | null {
  const known = points.filter((p): p is PriceObservation & { cents: number } => p.cents != null).sort((a, b) => a.at.getTime() - b.at.getTime());
  if (!known.length) return null;
  const limit = Math.max(when.getTime(), known[0]!.at.getTime());
  const last = new Map<string, number>();
  for (const p of known) if (p.at.getTime() <= limit) last.set(p.ad, p.cents);
  return Math.min(...last.values());
}

export type Change = { cents: number; bp: number };
/** Negative = cheaper. Null when a side is unknown. */
export function changeOf(from: number | null, to: number | null): Change | null {
  if (from == null || to == null || from <= 0) return null;
  return { cents: to - from, bp: Math.round(((to - from) / from) * 10_000) };
}

/** Within this many days a price already announced is not announced again (sources taking turns). */
export const SAME_PRICE_DAYS = 30;

/** A drop worth a notice: cheaper than a moment ago and not a price announced recently. */
export function isNewDrop(before: number | null, after: number | null, announced: readonly number[]): boolean {
  return before != null && after != null && after < before && !announced.includes(after);
}

export type DropPayload = {
  favorite: true; mode: "compra"; oldCents: number; priceCents: number; dropBp: number;
  priceM2Cents: number | null; startCents: number | null;
  /** The lower price is in another ad of the same home, found now. */
  otherAd?: boolean;
  /** Opened by the owner on the property page. */
  seen?: boolean;
  /** Banner closed by the owner (the bell and the badge stay). */
  dismissed?: boolean;
};

export type Place = { street: string | null; neighborhood: string | null; title: string | null };
export const placeName = (p: Place): string => [p.street, p.neighborhood].filter(Boolean).join(", ") || p.title?.replace(/^\[DEMONSTRAÇÃO\]\s*/, "") || "Imóvel";

/** "Baixou R$ 20.000: Rua X, Buritis". */
export const dropTitle = (d: Pick<DropPayload, "oldCents" | "priceCents">, place: Place): string => `Baixou ${brl(d.oldCents - d.priceCents)}: ${placeName(place)}`;

export function dropDetail(d: DropPayload): string {
  const total = changeOf(d.startCents, d.priceCents);
  return [
    `De ${brl(d.oldCents)} para ${brl(d.priceCents)} (${pctBp(d.dropBp)} a menos)`,
    d.priceM2Cents != null && `${brl(d.priceM2Cents)}/m²`,
    // Only when it says something the first line does not.
    total && total.cents < 0 && d.startCents !== d.oldCents && `${brl(-total.cents)} a menos desde que você acompanha (${pctBp(-total.bp)})`,
    d.otherAd && "preço em outro anúncio do mesmo imóvel",
  ].filter(Boolean).join(" · ");
}

export type AwayPayload = { favorite: true; mode: "compra"; /** Other ads of the home still online. */ others?: number; reason?: "favoritos" };
/** Title and explanation when an ad leaves or returns. Leaving is never read as a sale. */
export function awayText(kind: "indisponivel" | "voltou", p: Partial<AwayPayload>, place: Place): { title: string; detail: string } {
  const name = placeName(place);
  const others = p.others ? (p.others === 1 ? "Ainda há outro anúncio deste imóvel no ar." : `Ainda há outros ${p.others} anúncios deste imóvel no ar.`) : null;
  if (kind === "voltou") return p.reason === "favoritos" ? { title: `Voltou aos seus favoritos: ${name}`, detail: "Apareceu de novo na sua pasta do ZAP." } : { title: `Voltou ao ar: ${name}`, detail: ["O anúncio apareceu de novo no site.", others].filter(Boolean).join(" ") };
  if (p.reason === "favoritos") return { title: `Saiu dos seus favoritos do ZAP: ${name}`, detail: "O anúncio pode ter saído do ar ou você o tirou da pasta. Abra o anúncio para conferir." };
  return { title: `Saiu do ar: ${name}`, detail: ["O anúncio não está mais no site. Isso não quer dizer que foi vendido: confirme com o corretor.", others].filter(Boolean).join(" ") };
}

const dayNumber = (d: Date) => Date.parse(`${dayKey(d)}T00:00:00Z`) / 86_400_000;
/** Calendar days (São Paulo) between two instants, never negative. */
export const daysSince = (at: Date, now: Date): number => Math.max(0, dayNumber(now) - dayNumber(at));
/** "preço conferido hoje" / "ontem" / "há 4 dias". */
export function checkedLabel(at: Date, now: Date): string {
  const d = daysSince(at, now);
  return `preço conferido ${d === 0 ? "hoje" : d === 1 ? "ontem" : `há ${d} dias`}`;
}
/** From this many days without a check the app asks for the favourites button. */
export const STALE_CHECK_DAYS = 3;

/** What cards and the property page show about the price of a followed home. */
export type PriceFollow = {
  since: Date;
  startCents: number | null;
  currentCents: number | null;
  startCondoCents: number | null;
  condoCents: number | null;
  /** Last drop after he started following (the notice may be older than 30 days). */
  lastDrop: { cents: number; at: Date } | null;
  /** Drop he has not seen yet, in cents. */
  unseenDropCents: number | null;
  checkedAt: Date;
};

export const hasDropped = (f: PriceFollow | null | undefined): boolean => f != null && ((changeOf(f.startCents, f.currentCents)?.cents ?? 0) < 0 || f.lastDrop != null);

/** Condo fee change since following: information only, never a notice. */
export function condoText(f: PriceFollow): string | null {
  const c = changeOf(f.startCondoCents, f.condoCents);
  return c && c.cents !== 0 ? `Condomínio ${c.cents < 0 ? "caiu" : "subiu"} de ${brl(f.startCondoCents)} para ${brl(f.condoCents)}` : null;
}

export const dropsTitle = (n: number): string => (n === 1 ? "1 favorito baixou de preço" : `${n} favoritos baixaram de preço`);

/** Title and text of a notice about a followed home; null for every other kind of notice. */
export function followedNotice(kind: string, payload: object | null, place: Place): { title: string; detail: string } | null {
  const p = (payload ?? {}) as Partial<DropPayload>;
  if (p.favorite !== true) return null;
  if (kind === "baixa_preco" && p.oldCents != null && p.priceCents != null) return { title: dropTitle(p as DropPayload, place), detail: dropDetail(p as DropPayload) };
  return kind === "indisponivel" || kind === "voltou" ? awayText(kind, payload as Partial<AwayPayload>, place) : null;
}
