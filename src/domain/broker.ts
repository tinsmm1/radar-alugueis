import { brl, m2 } from "./money";
import { fullAddress, type PlaceRef } from "./visits";

export type BrokerItem = PlaceRef & { title: string; salePriceCents: number | null; areaM2: number | null; bedrooms: number | null; parking: number | null; url: string | null };

/** Editable starting text: what the broker needs to find each home and book the visits. */
export function brokerMessage(items: BrokerItem[]): string {
  const one = items.length === 1;
  const head = one ? "Olá! Tenho interesse neste imóvel e gostaria de agendar uma visita:" : `Olá! Tenho interesse nestes ${items.length} imóveis e gostaria de agendar visitas:`;
  const blocks = items.map((i, k) => {
    const facts = [
      i.salePriceCents != null && brl(i.salePriceCents), i.areaM2 != null && m2(i.areaM2),
      i.bedrooms != null && `${i.bedrooms} ${i.bedrooms === 1 ? "quarto" : "quartos"}`, i.parking != null && `${i.parking} ${i.parking === 1 ? "vaga" : "vagas"}`,
    ].filter(Boolean).join(", ");
    return [
      `${one ? "" : `${k + 1}. `}${i.title}`,
      fullAddress(i) ?? (i.neighborhood ? `${i.neighborhood} (endereço não divulgado no anúncio)` : "Endereço não divulgado no anúncio"),
      facts, i.url ?? "Sem link do anúncio",
    ].filter(Boolean).join("\n");
  });
  return [head, ...blocks, `${one ? "Ele ainda está disponível" : "Eles ainda estão disponíveis"}? Quais dias e horários você tem?`].join("\n\n");
}

/** Brazilian mobile or landline, with or without 55 → digits for wa.me; null when it is not a phone. */
export function whatsappNumber(raw: string): string | null {
  const d = raw.replace(/\D/g, "").replace(/^0+/, "");
  if (/^[1-9]\d{9,10}$/.test(d)) return `55${d}`;
  return /^55[1-9]\d{9,10}$/.test(d) ? d : null;
}

/** Without a number WhatsApp asks who to send it to. */
export function whatsappUrl(text: string, phone: string | null): string {
  return `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(text)}`;
}
