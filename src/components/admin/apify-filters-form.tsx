"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_COLLECT_FILTERS, type CollectFilters } from "@/domain/collect-filters";
import { PROPERTY_TYPES, TYPE_LABEL } from "@/domain/listing";
import { REGION_BAIRROS } from "@/domain/region";
import { saveApifyFilters } from "@/server/actions/apify";

const toNum = (v: string): number | null => {
  const n = Number(v.replace(/\D/g, ""));
  return v.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

/** 200000 → "200.000" while typing. */
const fmt = (v: number | null) => (v == null ? "" : v.toLocaleString("pt-BR"));

function NumberField({ id, label, value, max, onChange }: { id: string; label: string; value: number | null; max?: number; onChange: (v: number | null) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="numeric"
        placeholder="qualquer"
        value={fmt(value)}
        onChange={(e) => {
          const n = toNum(e.target.value);
          onChange(n != null && max != null ? Math.min(max, n) : n);
        }}
      />
    </div>
  );
}

const GROUPS = (["Centro-Sul", "Oeste"] as const).map((regional) => ({ regional, bairros: REGION_BAIRROS.filter((b) => b.regional === regional) }));

/** Filters sent to the Apify robots (they charge only for matching listings) and checked again on import. */
export function ApifyFiltersForm({ initial, summary }: { initial: CollectFilters; summary: string }) {
  const [f, setF] = useState<CollectFilters>(initial);
  const [saving, start] = useTransition();
  const router = useRouter();
  const set = (patch: Partial<CollectFilters>) => setF((cur) => ({ ...cur, ...patch }));
  const toggle = (name: string) => set({ bairros: f.bairros.includes(name) ? f.bairros.filter((b) => b !== name) : [...f.bairros, name] });
  const toggleGroup = (names: string[], all: boolean) => set({ bairros: all ? f.bairros.filter((b) => !names.includes(b)) : [...new Set([...f.bairros, ...names])] });

  const save = (next: CollectFilters | null) =>
    start(async () => {
      const res = await saveApifyFilters(next);
      if (!res.ok) return void toast.error(res.error);
      if (next == null) setF(DEFAULT_COLLECT_FILTERS);
      toast.success("Filtros salvos. Valem a partir da próxima execução do robô.");
      router.refresh();
    });

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save(f);
      }}
    >
      <p className="bg-muted/50 rounded-lg p-3 text-sm">
        <span className="font-medium">Em uso:</span> {summary}
      </p>
      <p className="text-sm">
        <span className="font-medium">Tipos:</span> {PROPERTY_TYPES.map((t) => TYPE_LABEL[t]).join(", ")}. <span className="text-muted-foreground">Casas, lofts, kitnets, flats e imóveis comerciais são sempre descartados, assim como aluguel.</span>
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <NumberField id="venda-min" label="Preço mínimo (R$)" value={f.vendaMin} max={100_000_000} onChange={(vendaMin) => set({ vendaMin })} />
        <NumberField id="venda-max" label="Preço máximo (R$)" value={f.vendaMax} max={100_000_000} onChange={(vendaMax) => set({ vendaMax })} />
        <NumberField id="area-min" label="Área mínima (m²)" value={f.areaMin} max={1000} onChange={(areaMin) => set({ areaMin })} />
        <NumberField id="quartos" label="Quartos (mínimo)" value={f.quartosMin} max={10} onChange={(quartosMin) => set({ quartosMin })} />
        <NumberField id="vagas" label="Vagas (mínimo)" value={f.vagasMin} max={10} onChange={(vagasMin) => set({ vagasMin })} />
      </div>
      {GROUPS.map(({ regional, bairros }) => {
        const names = bairros.map((b) => b.name);
        const all = names.every((n) => f.bairros.includes(n));
        return (
          <fieldset key={regional} className="space-y-2">
            <legend className="flex w-full items-center gap-3 text-sm font-medium">
              Bairros da {regional}
              <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => toggleGroup(names, all)}>
                {all ? "desmarcar todos" : "marcar todos"}
              </button>
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {names.map((name) => (
                <label key={name} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={f.bairros.includes(name)} onCheckedChange={() => toggle(name)} />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      <p className="text-muted-foreground text-xs">
        O robô já busca filtrado no que ele aceita (tipo, preço e quartos; área, vagas, bairro e ordem dos mais recentes quando o robô tem esses campos). O resto o Radar confere ao importar. Anúncio que não informa as vagas é guardado para você conferir. Cada execução mostra o que foi enviado em Administração, Execuções.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />}
          Salvar filtros
        </Button>
        <Button type="button" variant="outline" disabled={saving} onClick={() => save(null)}>
          <RotateCcw />
          Voltar ao padrão
        </Button>
      </div>
    </form>
  );
}
