"use client";
import { Columns2, List, Map as MapIcon, Plus, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { activeCount, PRESET, SORT_LABEL, SORTS, type Sort } from "@/domain/filters";
import { cn } from "@/lib/utils";
import { FilterPanel, type Facets } from "./filter-panel";
import { SaveSearchDialog } from "./save-search-dialog";
import { useFilterNav, type View } from "./use-filter-nav";

const VIEW_OPTIONS: Array<[View, string, typeof List]> = [["lista", "Lista", List], ["dividido", "Dividido", Columns2], ["mapa", "Mapa", MapIcon]];

export function ViewToggle({ className }: { className?: string }) {
  const { view, setView } = useFilterNav();
  return (
    <div role="radiogroup" aria-label="Visualização" className={cn("inline-flex rounded-lg border bg-card p-0.5", className)}>
      {VIEW_OPTIONS.map(([v, label, Icon]) => (
        <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors", view === v ? "bg-primary text-primary-foreground shadow-xs" : "hover:text-foreground", v === "dividido" && "hidden lg:inline-flex")}>
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

/** The owner's fixed criteria as chips: on by default, one tap removes them for this search or puts them back. */
function PresetChips({ noParking }: { noParking: number }) {
  const { filter: f, update } = useFilterNav();
  const mil = (v: number) => `R$ ${v.toLocaleString("pt-BR")}`;
  const hasPrice = f.precoMin != null || f.precoMax != null;
  const [min, max] = hasPrice ? [f.precoMin, f.precoMax] : [PRESET.precoMin, PRESET.precoMax];
  const price = min != null && max != null ? `${mil(min)} a ${mil(max)}` : min != null ? `A partir de ${mil(min)}` : `Até ${mil(max!)}`;
  const chips = [
    { key: "preco", text: price, on: hasPrice, set: (on: boolean) => update({ precoMin: on ? PRESET.precoMin : undefined, precoMax: on ? PRESET.precoMax : undefined }) },
    { key: "regiao", text: "Na minha região", on: f.naRegiao, set: (on: boolean) => update({ naRegiao: on }) },
    { key: "area", text: `${f.areaMin ?? PRESET.areaMin} m² ou mais`, on: f.areaMin != null, set: (on: boolean) => update({ areaMin: on ? PRESET.areaMin : undefined }) },
    { key: "quartos", text: `${f.quartosMin ?? PRESET.quartosMin}+ quartos`, on: f.quartosMin != null, set: (on: boolean) => update({ quartosMin: on ? PRESET.quartosMin : undefined }) },
    f.semVaga
      ? { key: "vagas", text: "Vaga não informada", on: true, set: () => update({ semVaga: false, vagasMin: PRESET.vagasMin }) }
      : { key: "vagas", text: `${f.vagasMin ?? PRESET.vagasMin}+ vagas`, on: f.vagasMin != null, set: (on: boolean) => update({ vagasMin: on ? PRESET.vagasMin : undefined }) },
    // Only orders the list: 2-bedroom homes that nothing makes up for go to the end.
    ...((f.quartosMin ?? 0) < 3 ? [{ key: "compensa", text: "2 quartos só se compensar", on: f.quartosCompensam, set: (on: boolean) => update({ quartosCompensam: on }) }] : []),
  ];
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5 text-xs">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          aria-pressed={c.on}
          aria-label={c.on ? `Remover ${c.text}` : `Exigir ${c.text}`}
          onClick={() => c.set(!c.on)}
          className={cn("inline-flex h-7 items-center gap-1 rounded-full border px-2.5 font-medium", c.on ? "border-primary bg-primary text-primary-foreground" : "border-dashed text-muted-foreground hover:text-foreground")}
        >
          {c.text}
          {c.on ? <X className="size-3" aria-hidden /> : <Plus className="size-3" aria-hidden />}
        </button>
      ))}
      <button
        type="button"
        aria-pressed={(f.quartosMin ?? 0) >= 3}
        onClick={() => update({ quartosMin: (f.quartosMin ?? 0) >= 3 ? PRESET.quartosMin : 3 })}
        className={cn("inline-flex h-7 items-center rounded-full border px-2.5 font-medium", (f.quartosMin ?? 0) >= 3 ? "border-primary bg-accent text-accent-foreground" : "bg-card hover:bg-accent")}
      >
        Só 3 quartos ou mais
      </button>
      {noParking > 0 && (
        <button type="button" onClick={() => update({ semVaga: true })} className="px-1 font-medium text-primary hover:underline">
          {noParking.toLocaleString("pt-BR")} sem vaga informada
        </button>
      )}
    </div>
  );
}

/** Results bar: count, mobile filters (sheet), sort, view and "save search". */
export function Toolbar({ total, noParking, facets }: { total: number; noParking: number; facets: Facets }) {
  const { filter, update, pending } = useFilterNav();
  const n = activeCount(filter) + (filter.bbox ? 1 : 0);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="mr-auto w-full text-sm text-muted-foreground sm:w-auto" aria-live="polite">
        <span className="font-semibold text-foreground tabular-nums">{total.toLocaleString("pt-BR")}</span> {total === 1 ? "imóvel encontrado" : "imóveis encontrados"}
        {pending && <span className="ml-2 inline-block size-2 animate-pulse rounded-full bg-primary align-middle" aria-label="Atualizando" />}
      </p>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline" size="sm" className="xl:hidden">
            <SlidersHorizontal />
            Filtros
            {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] leading-5 text-primary-foreground">{n}</span>}
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-[92vw] max-w-sm gap-0 overflow-y-auto p-0">
          <SheetHeader className="border-b">
            <SheetTitle>Filtros</SheetTitle>
            <SheetDescription>Os resultados atualizam a cada alteração.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pt-2 pb-8">
            <FilterPanel facets={facets} inSheet />
          </div>
        </SheetContent>
      </Sheet>
      <Select value={filter.ordem} onValueChange={(v) => update({ ordem: v as Sort })}>
        <SelectTrigger size="sm" className="w-[150px] bg-card sm:w-[190px]" aria-label="Ordenar por">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {SORTS.map((s) => (
            <SelectItem key={s} value={s}>
              {SORT_LABEL[s]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ViewToggle />
      <SaveSearchDialog />
      <PresetChips noParking={noParking} />
    </div>
  );
}
