"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/tracking/use-action";
import { chooseFolderStage } from "@/server/actions/import";

const OPTIONS = [["quero_visitar", "Quero visitar"], ["analise", "Em análise"]] as const;

/** The owner says what a folder of the ZAP means; its homes move to that column of the board. */
export function FolderStage({ id, initial }: { id: string; initial: string }) {
  const [stage, setStage] = useState(initial);
  const { pending, run } = useAction();
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="O que esta pasta significa">
      <span className="text-xs text-muted-foreground">Os imóveis desta pasta são:</span>
      {OPTIONS.map(([key, label]) => (
        <Button key={key} type="button" size="sm" variant={stage === key ? "default" : "outline"} aria-pressed={stage === key} disabled={pending}
          onClick={() => run(() => chooseFolderStage({ id, stage: key }), (d) => (d.moved ? `${d.moved.toLocaleString("pt-BR")} ${d.moved === 1 ? "imóvel foi" : "imóveis foram"} para ${label}.` : `Pasta marcada como ${label}.`), () => setStage(key))}>
          {label}
        </Button>
      ))}
    </div>
  );
}
