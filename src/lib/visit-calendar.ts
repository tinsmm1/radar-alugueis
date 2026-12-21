import { brl } from "@/domain/money";
import { fullAddress, mapsQuery, type CalendarVisit } from "@/domain/visits";
import type { AgendaVisit } from "@/server/tracking/queries";

/** What goes to Google Calendar and to the .ics file (the same text in both). */
export function calendarVisit(v: AgendaVisit): CalendarVisit {
  const details = [
    v.salePriceCents != null && `Preço: ${brl(v.salePriceCents)}`,
    v.brokerName && `Corretor: ${v.brokerName}`,
    v.brokerPhone && `Telefone: ${v.brokerPhone}`,
    !fullAddress(v.place) && "Endereço exato não divulgado no anúncio: confirme com o corretor.",
    v.url && `Anúncio: ${v.url}`,
  ].filter(Boolean).join("\n");
  return { id: v.id, at: v.at, title: `Visita: ${v.title}`, location: mapsQuery(v.place), details };
}
