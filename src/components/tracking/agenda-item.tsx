import Link from "next/link";
import { CalendarPlus, Download, MapPin } from "lucide-react";
import { DemoBadge } from "@/components/property/badges";
import { Photo } from "@/components/property/photo";
import { brl } from "@/domain/money";
import { formatVisit, fullAddress, googleCalendarUrl, isOverdue, mapsUrl } from "@/domain/visits";
import { cn } from "@/lib/utils";
import { calendarVisit } from "@/lib/visit-calendar";
import type { AgendaVisit } from "@/server/tracking/queries";
import { ChecklistView } from "./checklist-fields";
import { RatingBadge } from "./rating-stars";
import { VisitActions } from "./visit-actions";

const action = "inline-flex h-8 items-center gap-1 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-accent";

/** One visit of the agenda: pending (with actions and calendar links) or finished (with its report). */
export function AgendaItem({ v, now }: { v: AgendaVisit; now: Date }) {
  const pending = v.status === "agendada";
  const late = pending && isOverdue(v.at, now);
  const maps = mapsUrl(v.place);
  return (
    <li className={cn("space-y-3 rounded-xl border bg-card p-3", late && "border-amber-400")}>
      <div className="flex gap-3">
        <Photo src={v.photo} alt="" className="size-20 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1 space-y-0.5 text-sm">
          <p className="font-semibold">{late && "Você foi? "}{formatVisit(v.at, now)}</p>
          <Link href={`/imovel/${v.propertyId}?modo=compra#acompanhamento`} className="line-clamp-2 block font-medium text-primary hover:underline">{v.title}</Link>
          <p className="text-xs text-muted-foreground">{fullAddress(v.place) ?? `${v.place.neighborhood ?? "Bairro não informado"} (endereço não divulgado)`}</p>
          <p className="flex flex-wrap items-center gap-2 text-xs">{v.salePriceCents != null && brl(v.salePriceCents)}{(v.brokerName || v.brokerPhone) && <span>Corretor: {[v.brokerName, v.brokerPhone].filter(Boolean).join(", ")}</span>}<RatingBadge value={v.rating} />{v.isDemo && <DemoBadge />}</p>
        </div>
      </div>
      {v.comment && <p className="text-sm whitespace-pre-line">{v.comment}</p>}
      {v.checklist && <details className="text-sm"><summary className="cursor-pointer text-xs font-medium text-primary">Ver checklist</summary><div className="mt-2"><ChecklistView value={v.checklist} /></div></details>}
      <div className="flex flex-wrap gap-1.5">
        {maps && <a href={maps} target="_blank" rel="noopener noreferrer" className={action}><MapPin className="size-3.5" /> Google Maps</a>}
        {pending && !late && <a href={googleCalendarUrl(calendarVisit(v))} target="_blank" rel="noopener noreferrer" className={action}><CalendarPlus className="size-3.5" /> Google Agenda</a>}
        {pending && !late && <a href={`/api/visitas/${v.id}/ics`} download className={action}><Download className="size-3.5" /> Arquivo .ics</a>}
      </div>
      {pending && <VisitActions visit={v} propertyId={v.propertyId} title={v.title} overdue={late} />}
    </li>
  );
}
