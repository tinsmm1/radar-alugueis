"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Checklist } from "@/domain/tracking";
import { completeVisit } from "@/server/actions/tracking";
import { ChecklistFields } from "./checklist-fields";
import { RatingInput } from "./rating-stars";
import { useAction } from "./use-action";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; visitId: number; title: string };

/** Report of a visit that happened: rating, comment and checklist (all optional). */
export function DoneDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {/* A tap outside must not throw away a half-filled checklist. */}
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Como foi a visita?</DialogTitle>
          <DialogDescription>{props.title}</DialogDescription>
        </DialogHeader>
        <DoneForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function DoneForm({ onOpenChange, visitId }: Props) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [checklist, setChecklist] = useState<Checklist>({ items: {}, renovationCents: null });
  const { pending, run } = useAction();
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium">Sua nota</p>
        <RatingInput value={rating} onChange={setRating} label="Nota da visita" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="visit-comment">Comentário</Label>
        <Textarea id="visit-comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} rows={3} placeholder="O que gostou, o que incomodou, o que perguntar" />
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Checklist da visita</p>
        <ChecklistFields value={checklist} onChange={setChecklist} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Voltar</Button>
        <Button type="button" disabled={pending} onClick={() => run(() => completeVisit(visitId, { rating, comment, checklist }), "Visita registrada.", () => onOpenChange(false))}>Salvar visita</Button>
      </div>
    </div>
  );
}
