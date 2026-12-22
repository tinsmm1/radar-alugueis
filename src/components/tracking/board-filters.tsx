"use client";
import { Input } from "@/components/ui/input";
import { BOARD_SORTS, EMPTY_BOARD_FILTER, type BoardFilter, type BoardItem, type BoardSort } from "@/domain/board";
import { groupDigits, parseBrNumber } from "@/domain/money";
import { WALK_LIMIT_M } from "@/domain/places";
import { NativeSelect } from "./native-select";

const uniq = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, "pt-BR"));

function NumberField({ label, value, onChange, placeholder }: { label: string; value: number | null; onChange: (v: number | null) => void; placeholder: string }) {
  return (
    <label className="space-y-1 text-xs text-muted-foreground">
      {label}
      <Input inputMode="numeric" value={value == null ? "" : groupDigits(String(value))} placeholder={placeholder} onChange={(e) => onChange(parseBrNumber(groupDigits(e.target.value.replace(/,/g, ""))))} className="h-9 text-foreground" />
    </label>
  );
}

export function BoardFilters({ items, filter: f, onChange, sort, onSort }: { items: BoardItem[]; filter: BoardFilter; onChange: (f: BoardFilter) => void; sort: BoardSort; onSort: (s: BoardSort) => void }) {
  const set = (patch: Partial<BoardFilter>) => onChange({ ...f, ...patch });
  const bairros = uniq(items.filter((i) => !f.regional || i.regional === f.regional).map((i) => i.neighborhood));
  const active = JSON.stringify(f) !== JSON.stringify(EMPTY_BOARD_FILTER);
  return (
    <div role="group" aria-label="Filtros" className="grid grid-cols-2 items-end gap-2 rounded-xl border bg-card p-3 sm:grid-cols-3 lg:grid-cols-6">
      <label className="space-y-1 text-xs text-muted-foreground">Regional
        <NativeSelect value={f.regional} onChange={(e) => set({ regional: e.target.value, bairro: "" })} className="text-foreground"><option value="">Todas</option>{uniq(items.map((i) => i.regional)).map((r) => <option key={r}>{r}</option>)}</NativeSelect>
      </label>
      <label className="space-y-1 text-xs text-muted-foreground">Bairro
        <NativeSelect value={f.bairro} onChange={(e) => set({ bairro: e.target.value })} className="text-foreground"><option value="">Todos</option>{bairros.map((b) => <option key={b}>{b}</option>)}</NativeSelect>
      </label>
      <NumberField label="Área mínima (m²)" value={f.areaMin} onChange={(areaMin) => set({ areaMin })} placeholder="90" />
      <NumberField label="Preço máximo (R$)" value={f.priceMax} onChange={(priceMax) => set({ priceMax })} placeholder="700.000" />
      <NumberField label="Distância mínima de vila ou favela (m)" value={f.surroundingsMin} onChange={(surroundingsMin) => set({ surroundingsMin })} placeholder="400" />
      <label className="space-y-1 text-xs text-muted-foreground">Ordenar por
        <NativeSelect value={sort} onChange={(e) => onSort(e.target.value as BoardSort)} className="text-foreground">{Object.entries(BOARD_SORTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect>
      </label>
      <label className="col-span-2 flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={f.gymOnFoot} onChange={(e) => set({ gymOnFoot: e.target.checked })} className="size-4 accent-primary" />
        Academia a até {WALK_LIMIT_M} m a pé
      </label>
      <label className="col-span-2 flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" checked={f.dropped} onChange={(e) => set({ dropped: e.target.checked })} className="size-4 accent-primary" />
        Baixou de preço
      </label>
      {active && <button type="button" onClick={() => onChange(EMPTY_BOARD_FILTER)} className="h-9 text-left text-sm font-medium text-primary hover:underline">Limpar filtros</button>}
    </div>
  );
}
