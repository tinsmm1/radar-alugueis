"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { setStage } from "@/server/actions/tracking";
import { useAction } from "./use-action";

const REASONS = ["Preço alto", "Localização", "Pequeno", "Precisa de muita reforma", "Barulho", "Sem viabilidade de carregador", "Vaga ruim", "Já foi vendido"];
type Props = { open: boolean; onOpenChange: (open: boolean) => void; propertyId: number; title: string };

export function DiscardDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Descartar imóvel</DialogTitle>
          <DialogDescription>{props.title}. Visitas agendadas para ele serão canceladas.</DialogDescription>
        </DialogHeader>
        <DiscardForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function DiscardForm({ onOpenChange, propertyId }: Props) {
  const [reason, setReason] = useState("");
  const { pending, run } = useAction();
  const discard = () =>
    run(() => setStage(propertyId, "descartado", reason), (d) => (d.cancelledVisits ? "Imóvel descartado e visita cancelada." : "Imóvel descartado."), () => onOpenChange(false));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {REASONS.map((r) => (
          <button key={r} type="button" onClick={() => setReason((x) => (x ? `${x}, ${r.toLowerCase()}` : r))} className="rounded-full border px-2.5 py-1 text-xs hover:bg-accent">{r}</button>
        ))}
      </div>
      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} aria-label="Motivo" placeholder="Motivo (opcional)" />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
        <Button type="button" variant="destructive" disabled={pending} onClick={discard}>Descartar</Button>
      </div>
    </div>
  );
}
