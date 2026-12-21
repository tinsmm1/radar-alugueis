"use client";
import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { STAGE_LABEL, STAGES, type TrackStage } from "@/domain/tracking";
import { setStage } from "@/server/actions/tracking";
import { DiscardDialog } from "./discard-dialog";
import { ScheduleDialog } from "./schedule-dialog";
import { useAction } from "./use-action";

/** Moves a property between stages. Scheduling asks for the date and discarding for the reason. */
export function StageMenu({ propertyId, title, stage, hasVisit, className }: { propertyId: number; title: string; stage: TrackStage | null; hasVisit: boolean; className?: string }) {
  const [dialog, setDialog] = useState<"agendar" | "descartar" | null>(null);
  const { pending, run } = useAction();
  const pick = (s: TrackStage) => {
    if (s === stage) return;
    if (s === "agendado" && !hasVisit) return setDialog("agendar");
    if (s === "descartado") return setDialog("descartar");
    run(() => setStage(propertyId, s), `Movido para ${STAGE_LABEL[s]}.`);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={pending} className={className} aria-label={stage ? `Etapa: ${STAGE_LABEL[stage]}. Mudar` : "Escolher etapa"}>
            {stage ? STAGE_LABEL[stage] : "Acompanhar"} <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-44">
          {STAGES.map((s) => (
            <DropdownMenuItem key={s} onSelect={() => pick(s)}>
              <Check className={s === stage ? "" : "invisible"} /> {STAGE_LABEL[s]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <ScheduleDialog open={dialog === "agendar"} onOpenChange={(o) => setDialog(o ? "agendar" : null)} propertyId={propertyId} title={title} />
      <DiscardDialog open={dialog === "descartar"} onOpenChange={(o) => setDialog(o ? "descartar" : null)} propertyId={propertyId} title={title} />
    </>
  );
}
