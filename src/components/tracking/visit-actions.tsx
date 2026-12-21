"use client";
import { useState } from "react";
import { CalendarClock, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cancelVisit } from "@/server/actions/tracking";
import { DoneDialog } from "./done-dialog";
import { ScheduleDialog, type VisitRef } from "./schedule-dialog";
import { useAction } from "./use-action";

/** Done, reschedule and cancel for a pending visit; `overdue` phrases the first one as an answer to "Você foi?". */
export function VisitActions({ visit, propertyId, title, overdue }: { visit: VisitRef; propertyId: number; title: string; overdue?: boolean }) {
  const [dialog, setDialog] = useState<"feita" | "remarcar" | null>(null);
  const [asking, setAsking] = useState(false);
  const { pending, run } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button type="button" size="sm" variant={overdue ? "default" : "outline"} onClick={() => setDialog("feita")}><Check /> {overdue ? "Sim, fui" : "Já fui"}</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => setDialog("remarcar")}><CalendarClock /> Remarcar</Button>
      {asking ? (
        <>
          <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => run(() => cancelVisit(visit.id), "Visita cancelada.")}>Confirmar cancelamento</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>Manter</Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(true)}><X /> Cancelar visita</Button>
      )}
      <DoneDialog open={dialog === "feita"} onOpenChange={(o) => setDialog(o ? "feita" : null)} visitId={visit.id} title={title} />
      <ScheduleDialog open={dialog === "remarcar"} onOpenChange={(o) => setDialog(o ? "remarcar" : null)} propertyId={propertyId} title={title} visit={visit} />
    </div>
  );
}
