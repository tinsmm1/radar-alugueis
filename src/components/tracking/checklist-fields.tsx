"use client";
import { useState } from "react";
import { Zap } from "lucide-react";
import { Input } from "@/components/ui/input";
import { brl, groupDigits, parseBrNumber } from "@/domain/money";
import { CHECK_STATUS, CHECK_STATUS_LABEL, CHECKLIST, type Checklist, type ChecklistKey, type CheckStatus } from "@/domain/tracking";
import { cn } from "@/lib/utils";

const TONE: Record<CheckStatus, string> = { bom: "border-emerald-600 bg-emerald-600 text-white", atencao: "border-amber-500 bg-amber-400 text-amber-950", ruim: "border-rose-600 bg-rose-600 text-white" };
const TEXT: Record<CheckStatus, string> = { bom: "text-emerald-700", atencao: "text-amber-700", ruim: "text-rose-700" };

/** The visit checklist: one tap per item, details only when needed. */
export function ChecklistFields({ value, onChange }: { value: Checklist; onChange: (c: Checklist) => void }) {
  const [cost, setCost] = useState(() => (value.renovationCents == null ? "" : groupDigits(String(value.renovationCents / 100).replace(".", ","))));
  const set = (key: ChecklistKey, patch: { status?: CheckStatus; note?: string }) => onChange({ ...value, items: { ...value.items, [key]: { ...value.items[key], ...patch } } });
  const changeCost = (raw: string) => {
    const text = groupDigits(raw);
    const n = parseBrNumber(text);
    setCost(text);
    onChange({ ...value, renovationCents: n == null ? null : Math.round(n * 100) });
  };
  return (
    <ul className="divide-y rounded-lg border">
      {CHECKLIST.map((c) => {
        const it = value.items[c.key];
        const important = "important" in c;
        return (
          <li key={c.key} className={cn("space-y-1.5 p-2.5", important && "bg-amber-50")}>
            <p className="flex items-center gap-1 text-sm font-medium">{important && <Zap className="size-4 fill-amber-400 text-amber-600" aria-hidden />}{c.label}</p>
            <p className="text-xs text-muted-foreground">{c.hint}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <div role="group" aria-label={c.label} className="flex gap-1">
                {CHECK_STATUS.map((s) => (
                  <button key={s} type="button" aria-pressed={it?.status === s} onClick={() => set(c.key, { status: it?.status === s ? undefined : s })} className={cn("h-8 rounded-md border bg-background px-2.5 text-xs font-medium", it?.status === s && TONE[s])}>{CHECK_STATUS_LABEL[s]}</button>
                ))}
              </div>
              <Input value={it?.note ?? ""} maxLength={500} onChange={(e) => set(c.key, { note: e.target.value })} aria-label={`Observação: ${c.label}`} placeholder="Observação" className="min-w-32 flex-1" />
            </div>
            {c.key === "reforma" && <Input inputMode="decimal" value={cost} onChange={(e) => changeCost(e.target.value)} aria-label="Custo estimado da reforma em reais" placeholder="Custo estimado (R$)" />}
          </li>
        );
      })}
    </ul>
  );
}

/** Answers of a finished visit, only what was filled in. */
export function ChecklistView({ value }: { value: Checklist }) {
  return (
    <ul className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
      {CHECKLIST.map((c) => {
        const it = value.items[c.key];
        const cost = c.key === "reforma" ? value.renovationCents : null;
        if (!it && cost == null) return null;
        return (
          <li key={c.key}>
            <span className="text-muted-foreground">{c.label}: </span>
            {it?.status && <b className={TEXT[it.status]}>{CHECK_STATUS_LABEL[it.status]}</b>}
            {it?.note && <span>{it.status ? ", " : ""}{it.note}</span>}
            {cost != null && <span> (custo estimado {brl(cost)})</span>}
          </li>
        );
      })}
    </ul>
  );
}
