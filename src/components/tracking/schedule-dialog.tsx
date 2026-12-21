"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { localInputValue, parseLocalDateTime } from "@/domain/visits";
import { rescheduleVisit, scheduleVisit } from "@/server/actions/tracking";
import { useAction } from "./use-action";

export type VisitRef = { id: number; at: Date; brokerName?: string | null; brokerPhone?: string | null };
type Props = { open: boolean; onOpenChange: (open: boolean) => void; propertyId: number; title: string; visit?: VisitRef };

/** Schedules a visit, or moves an existing one when `visit` is given. Times are São Paulo time. */
export function ScheduleDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{props.visit ? "Remarcar visita" : "Agendar visita"}</DialogTitle>
          <DialogDescription>{props.title}</DialogDescription>
        </DialogHeader>
        <ScheduleForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ScheduleForm({ onOpenChange, propertyId, visit }: Props) {
  const [at, setAt] = useState(() => (visit ? localInputValue(visit.at) : ""));
  const [brokerName, setName] = useState(visit?.brokerName ?? "");
  const [brokerPhone, setPhone] = useState(visit?.brokerPhone ?? "");
  const [openedAt] = useState(() => Date.now());
  const { pending, run } = useAction();
  const parsed = parseLocalDateTime(at);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const form = { at, brokerName, brokerPhone };
    run<unknown>(async () => (visit ? rescheduleVisit(visit.id, form) : scheduleVisit(propertyId, form)), visit ? "Visita remarcada." : "Visita agendada.", () => onOpenChange(false));
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="visit-at">Data e horário (Brasília)</Label>
        <Input id="visit-at" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} />
        {parsed && parsed.getTime() < openedAt && <p className="text-xs text-amber-700">Este horário já passou: a visita vai aparecer na agenda perguntando se você foi.</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="visit-broker">Corretor (opcional)</Label>
          <Input id="visit-broker" value={brokerName} maxLength={120} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="visit-phone">Telefone (opcional)</Label>
          <Input id="visit-phone" type="tel" value={brokerPhone} maxLength={30} placeholder="(31) 99999-9999" onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
        <Button type="submit" disabled={pending || !parsed}>{visit ? "Remarcar" : "Agendar"}</Button>
      </div>
    </form>
  );
}
