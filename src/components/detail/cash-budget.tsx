"use client";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { brl, groupDigits, parseBrNumber } from "@/domain/money";
import { cashPurchase, FEE_FALLBACK_PCT, FEES_SOURCE, FEES_YEAR, ITBI_PCT, notaryFee, PURCHASE_NOTE } from "@/domain/purchase";

/** "700.000" → cents; empty or unreadable → null (the calculated value applies). */
const toCents = (text: string): number | null => {
  const n = parseBrNumber(text);
  return text.trim() === "" || n == null || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100);
};
const fromCents = (c: number) => (c / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });

function Field({ id, label, value, placeholder, suffix, onChange }: { id: string; label: string; value: string; placeholder: string; suffix?: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      <div className="relative">
        <Input id={id} inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(groupDigits(e.target.value))} className="h-9 pr-8" />
        {suffix && <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  );
}

function Row({ label, hint, cents }: { label: string; hint?: string; cents: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-3 py-2">
      <dt className="text-muted-foreground">
        {label}
        {hint && <span className="block text-[11px]">{hint}</span>}
      </dt>
      <dd className="shrink-0 tabular-nums">{brl(cents)}</dd>
    </div>
  );
}

/** Money needed to buy this home in cash: price, ITBI, deed and registry, all editable. */
export function CashBudget({ priceCents }: { priceCents: number }) {
  const start = { price: fromCents(priceCents), itbi: String(ITBI_PCT), deed: "", registry: "" };
  const [v, setV] = useState(start);
  const price = toCents(v.price) ?? priceCents;
  const itbiPct = Math.min(100, parseBrNumber(v.itbi) ?? ITBI_PCT);
  const deedCents = toCents(v.deed);
  const registryCents = toCents(v.registry);
  const c = cashPurchase(price, { itbiPct, deedCents, registryCents });
  const fee = notaryFee(price);
  const feeHint = (typed: number | null) => (typed != null ? "valor informado por você" : fee.basis === "tabela" ? `tabela de ${FEES_YEAR} do TJMG` : `estimativa: ${FEE_FALLBACK_PCT}% do preço, fora das faixas confirmadas`);
  const set = (key: keyof typeof v) => (value: string) => setV((cur) => ({ ...cur, [key]: value }));
  const changed = (Object.keys(start) as Array<keyof typeof start>).some((k) => v[k] !== start[k]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field id="cash-price" label="Preço negociado (R$)" value={v.price} placeholder={fromCents(priceCents)} onChange={set("price")} />
        <Field id="cash-itbi" label="ITBI" suffix="%" value={v.itbi} placeholder={String(ITBI_PCT)} onChange={set("itbi")} />
        <Field id="cash-deed" label="Escritura (R$)" value={v.deed} placeholder={fromCents(fee.cents)} onChange={set("deed")} />
        <Field id="cash-registry" label="Registro (R$)" value={v.registry} placeholder={fromCents(fee.cents)} onChange={set("registry")} />
      </div>
      <dl className="divide-y rounded-xl border text-sm">
        <Row label="Preço" cents={c.priceCents} />
        <Row label={`ITBI (${itbiPct.toLocaleString("pt-BR")}%)`} hint="pago à Prefeitura por quem compra" cents={c.itbiCents} />
        <Row label="Escritura" hint={feeHint(deedCents)} cents={c.deedCents} />
        <Row label="Registro" hint={feeHint(registryCents)} cents={c.registryCents} />
        <div className="flex items-baseline justify-between gap-3 bg-accent/40 px-3 py-2.5 font-semibold">
          <dt>Total necessário (estimativa)</dt>
          <dd className="tabular-nums" data-testid="cash-total">{brl(c.totalCents)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground">
        <p className="max-w-prose">
          {PURCHASE_NOTE} Tabela de cartório: <a href={FEES_SOURCE.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{FEES_SOURCE.label}</a>.
        </p>
        {changed && (
          <button type="button" onClick={() => setV(start)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <RotateCcw className="size-3" /> Desfazer mudanças
          </button>
        )}
      </div>
    </div>
  );
}
