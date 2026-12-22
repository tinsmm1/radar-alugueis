"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Columns3, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EMPTY_BOARD_FILTER, matchesBoard, sortBoard, type BoardFilter, type BoardItem, type BoardSort } from "@/domain/board";
import { STAGE_LABEL, STAGES, type TrackStage } from "@/domain/tracking";
import { COMPARE_MAX, useCompare } from "@/lib/compare";
import { cn } from "@/lib/utils";
import { BoardCard } from "./board-card";
import { BoardFilters } from "./board-filters";
import { BrokerDialog } from "./broker-dialog";

const PAGE = 30;

/** The control board: columns by stage on a wide screen, one stage at a time (tabs) on a phone. */
export function Board({ items, now, initialStage, dropped = false }: { items: BoardItem[]; now: Date; initialStage: TrackStage | null; dropped?: boolean }) {
  const [filter, setFilter] = useState<BoardFilter>({ ...EMPTY_BOARD_FILTER, dropped });
  const [sort, setSort] = useState<BoardSort>("avaliacao");
  const [tab, setTab] = useState<TrackStage>(() => initialStage ?? STAGES.find((s) => items.some((i) => i.stage === s && matchesBoard(i, { ...EMPTY_BOARD_FILTER, dropped }))) ?? "analise");
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [limit, setLimit] = useState<Partial<Record<TrackStage, number>>>({});
  const [sending, setSending] = useState(false);
  const compare = useCompare();
  const router = useRouter();
  const columns = useMemo(() => {
    const shown = items.filter((i) => matchesBoard(i, filter));
    return STAGES.map((stage) => ({ stage, cards: sortBoard(shown.filter((i) => i.stage === stage), stage, sort) }));
  }, [items, filter, sort]);
  // Only what is visible under the current filter counts as selected.
  const selected = columns.flatMap((c) => c.cards).filter((i) => picked.has(i.id));
  const pick = (id: number, on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const goCompare = () => {
    if (selected.length > COMPARE_MAX) return void toast.info(`O comparador aceita até ${COMPARE_MAX} imóveis. Desmarque ${selected.length - COMPARE_MAX}.`);
    const ids = selected.map((i) => i.id);
    compare.set(ids);
    router.push(`/comparar?ids=${ids.join(",")}`);
  };
  return (
    <div className="space-y-4">
      <BoardFilters items={items} filter={filter} onChange={setFilter} sort={sort} onSort={setSort} />
      <div role="group" aria-label="Etapas" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden">
        {columns.map(({ stage, cards }) => (
          <button key={stage} type="button" aria-pressed={tab === stage} onClick={() => setTab(stage)} className={cn("h-9 shrink-0 rounded-full border bg-card px-3 text-sm font-medium text-muted-foreground", tab === stage && "border-primary bg-accent text-accent-foreground")}>
            {STAGE_LABEL[stage]} ({cards.length})
          </button>
        ))}
      </div>
      <div className="lg:grid lg:auto-cols-[minmax(250px,1fr)] lg:grid-flow-col lg:gap-3 lg:overflow-x-auto lg:pb-3">
        {columns.map(({ stage, cards }) => {
          const max = limit[stage] ?? PAGE;
          return (
            <section key={stage} aria-label={STAGE_LABEL[stage]} className={cn("min-w-0 lg:rounded-xl lg:bg-muted/60 lg:p-2", tab !== stage && "max-lg:hidden")}>
              <h2 className="mb-2 hidden px-1 text-sm font-semibold lg:block">{STAGE_LABEL[stage]} <span className="font-normal text-muted-foreground">{cards.length}</span></h2>
              {cards.length === 0 && <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">Nenhum imóvel nesta etapa{JSON.stringify(filter) !== JSON.stringify(EMPTY_BOARD_FILTER) && " com estes filtros"}.</p>}
              <div className="grid gap-3 sm:max-lg:grid-cols-2">
                {cards.slice(0, max).map((i) => <BoardCard key={i.id} item={i} now={now} selected={picked.has(i.id)} onSelect={(on) => pick(i.id, on)} />)}
              </div>
              {cards.length > max && <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => setLimit({ ...limit, [stage]: max + PAGE })}>Mostrar mais ({cards.length - max})</Button>}
            </section>
          );
        })}
      </div>
      {selected.length > 0 && (
        <div role="region" aria-label="Selecionados" className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-2 rounded-xl border bg-card p-2 shadow-lg lg:bottom-6">
          <span className="px-1 text-sm font-medium tabular-nums">{selected.length}<span className="max-sm:sr-only"> {selected.length === 1 ? "selecionado" : "selecionados"}</span></span>
          <Button type="button" variant="outline" className="h-9" disabled={selected.length < 2} onClick={goCompare}><Columns3 /> Comparar</Button>
          <Button type="button" className="h-9" onClick={() => setSending(true)}><Send /> <span className="sm:hidden">Corretor</span><span className="max-sm:hidden">Mandar para o corretor</span></Button>
          <Button type="button" variant="ghost" size="icon" onClick={() => setPicked(new Set())} aria-label="Limpar seleção"><X /></Button>
        </div>
      )}
      <BrokerDialog open={sending} onOpenChange={setSending} items={selected} onSent={() => setPicked(new Set())} />
    </div>
  );
}
