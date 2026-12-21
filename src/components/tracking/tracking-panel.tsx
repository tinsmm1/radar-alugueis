"use client";
import Link from "next/link";
import { useState } from "react";
import { CalendarPlus, NotebookPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CONDITION_LABEL, CONDITIONS, NOTE_MAX, type Condition } from "@/domain/tracking";
import { formatVisit, isOverdue } from "@/domain/visits";
import { setCondition, setFloor, setNote, setRating } from "@/server/actions/tracking";
import type { PropertyTrackingView } from "@/server/tracking/queries";
import { ChecklistView } from "./checklist-fields";
import { NativeSelect } from "./native-select";
import { RatingBadge, RatingInput } from "./rating-stars";
import { ScheduleDialog } from "./schedule-dialog";
import { StageMenu } from "./stage-menu";
import { useAction } from "./use-action";
import { VisitActions } from "./visit-actions";

/** The owner's follow-up of one property: stage, rating, condition, note and visits. */
export function TrackingPanel({ propertyId, title, data }: { propertyId: number; title: string; data: PropertyTrackingView }) {
  const { tracking: t, visits, now } = data;
  const [scheduling, setScheduling] = useState(false);
  const { pending, run } = useAction();
  const next = visits.filter((v) => v.status === "agendada").reverse();
  const history = visits.filter((v) => v.status !== "agendada");
  return (
    <section id="acompanhamento" aria-label="Meu acompanhamento" className="scroll-mt-20 space-y-4 rounded-2xl border border-primary/30 bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Meu acompanhamento</h2>
        <Link href="/meus-imoveis" className="text-sm font-medium text-primary hover:underline">Ver todos os meus imóveis</Link>
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Etapa</p>
          <StageMenu propertyId={propertyId} title={title} stage={t?.stage ?? null} hasVisit={next.length > 0} className="h-9" />
        </div>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Minha nota</p>
          <RatingInput value={t?.rating ?? null} disabled={pending} onChange={(v) => run(() => setRating(propertyId, v))} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="track-condition" className="text-xs font-normal text-muted-foreground">Estado do imóvel</Label>
          <NativeSelect id="track-condition" value={t?.condition ?? ""} disabled={pending} onChange={(e) => run(() => setCondition(propertyId, (e.target.value || null) as Condition | null), "Estado salvo.")}>
            <option value="">Não avaliei</option>
            {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="track-floor" className="text-xs font-normal text-muted-foreground">Andar</Label>
          <Input
            id="track-floor" key={t?.floor ?? ""} type="number" min={0} max={100} defaultValue={t?.floor ?? ""} disabled={pending} placeholder="0 = térreo" className="h-9 w-28"
            onBlur={(e) => {
              const value = e.target.value.trim() === "" ? null : Number(e.target.value);
              if (value !== (t?.floor ?? null)) run(() => setFloor(propertyId, value), "Andar salvo.");
            }}
          />
        </div>
        <Button type="button" className="h-9" onClick={() => setScheduling(true)}><CalendarPlus /> Agendar visita</Button>
      </div>
      {t?.stage === "descartado" && t.discardReason && <p className="text-sm text-muted-foreground">Descartado: {t.discardReason}</p>}
      {t?.sentToBrokerAt && <p className="text-xs text-muted-foreground">Enviado ao corretor em {formatVisit(t.sentToBrokerAt, now)}.</p>}
      <NoteField key={t?.note ?? ""} propertyId={propertyId} initial={t?.note ?? ""} />
      {next.map((v) => (
        <div key={v.id} className="space-y-2 rounded-xl border bg-accent/40 p-3 text-sm">
          <p><b>{isOverdue(v.at, now) ? "Você foi?" : "Visita agendada:"}</b> {formatVisit(v.at, now)}{v.brokerName && ` com ${v.brokerName}`}{v.brokerPhone && ` (${v.brokerPhone})`}</p>
          <VisitActions visit={v} propertyId={propertyId} title={title} overdue={isOverdue(v.at, now)} />
        </div>
      ))}
      {history.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Histórico de visitas</h3>
          <ul className="space-y-2">
            {history.map((v) => (
              <li key={v.id} className="space-y-1.5 rounded-xl border p-3 text-sm">
                <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{formatVisit(v.at, now)}</span><span className="text-xs text-muted-foreground">{v.status === "realizada" ? "Realizada" : "Cancelada"}</span><RatingBadge value={v.rating} /></p>
                {v.comment && <p className="whitespace-pre-line">{v.comment}</p>}
                {v.checklist && <ChecklistView value={v.checklist} />}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ScheduleDialog open={scheduling} onOpenChange={setScheduling} propertyId={propertyId} title={title} />
    </section>
  );
}

function NoteField({ propertyId, initial }: { propertyId: number; initial: string }) {
  const [open, setOpen] = useState(false);
  const [note, setText] = useState(initial);
  const { pending, run } = useAction();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-start gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-sm hover:border-primary/40">
        <NotebookPen className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className={initial ? "whitespace-pre-line" : "text-muted-foreground"}>{initial || "Anotar impressões, dúvidas, contato"}</span>
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <Textarea value={note} onChange={(e) => setText(e.target.value)} maxLength={NOTE_MAX} rows={3} autoFocus aria-label="Anotação" />
      <div className="flex gap-1.5">
        <Button type="button" size="sm" disabled={pending} onClick={() => run(() => setNote(propertyId, note), "Anotação salva.", () => setOpen(false))}>Salvar anotação</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setText(initial); setOpen(false); }}>Voltar</Button>
      </div>
    </div>
  );
}
