"use client";
import Link from "next/link";
import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { DemoBadge } from "@/components/property/badges";
import { Photo } from "@/components/property/photo";
import { bestValue, compareSummary, type CompareItem } from "@/domain/compare";
import { STATUS_LABEL, type ListingStatus } from "@/domain/lifecycle";
import { cn } from "@/lib/utils";
import { RemoveFromCompare } from "./compare-sync";
import { ROWS } from "./rows";

/**
 * Side-by-side table; the best value of each row is highlighted when values differ. On a phone
 * each label sits on its own line above the values, so two homes fit without scrolling.
 */
export function CompareTable({ items }: { items: CompareItem[] }) {
  const [onlyDiff, setOnlyDiff] = useState(false);
  const several = items.length > 1;
  const summary = new Map(compareSummary(items).map((s) => [s.id, s]));
  const rows = ROWS.filter((r) => !(r.onlyWhenKnown && items.every((i) => r.key(i) == null)) && (!onlyDiff || !several || new Set(items.map(r.key)).size > 1));
  return (
    <div className="space-y-3">
      {several && (
        <label className="inline-flex h-9 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} className="size-4 accent-primary" /> Só diferenças
        </label>
      )}
      <div className="max-h-[85dvh] overflow-auto rounded-2xl border bg-card">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <td className="hidden bg-card md:table-cell" />
              {items.map((i) => (
                <td key={i.id} className="min-w-40 p-2 align-top md:min-w-48 md:p-3">
                  <div className="relative overflow-hidden rounded-xl border">
                    <Photo src={i.photo} alt="" className="h-24 w-full md:h-32" />
                    <div className="absolute top-1.5 right-1.5"><RemoveFromCompare id={i.id} /></div>
                    {i.isDemo && <DemoBadge className="absolute bottom-1.5 left-1.5 bg-white/95" />}
                  </div>
                  {i.status !== "ativo" && <span className="mt-1 block text-xs font-medium text-amber-700">{STATUS_LABEL[i.status as ListingStatus] ?? i.status}</span>}
                </td>
              ))}
            </tr>
            <tr>
              <td className="sticky top-0 left-0 z-30 hidden w-40 min-w-40 border-b bg-card md:table-cell" />
              {items.map((i) => (
                <th key={i.id} scope="col" className="sticky top-0 z-20 border-b bg-card px-2 py-2 text-left align-top font-medium md:px-3">
                  <Link href={`/imovel/${i.id}`} className="line-clamp-2 hover:text-primary">{i.title}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {several && (
              <tr>
                <th scope="row" className="sticky left-0 z-10 hidden bg-card p-3 text-left align-top text-xs font-medium text-muted-foreground md:table-cell">Em resumo</th>
                {items.map((i) => {
                  const s = summary.get(i.id);
                  return (
                    <td key={i.id} className="space-y-1.5 p-2 align-top text-xs md:p-3">
                      {s?.strength && <p className="flex gap-1.5"><ThumbsUp className="mt-0.5 size-3.5 shrink-0 text-positive" aria-label="Ponto forte" />{s.strength}</p>}
                      {s?.weakness && <p className="flex gap-1.5"><ThumbsDown className="mt-0.5 size-3.5 shrink-0 text-rose-600" aria-label="Ponto fraco" />{s.weakness}</p>}
                      {!s?.strength && !s?.weakness && <p className="text-muted-foreground">Sem diferença relevante nos dados conhecidos.</p>}
                    </td>
                  );
                })}
              </tr>
            )}
            {rows.map((r) => {
              const best = r.best && r.value ? bestValue(items.map(r.value), r.best) : null;
              return [
                <tr key={`${r.label}-celular`} aria-hidden className="md:hidden">
                  <td colSpan={items.length} className="border-t bg-muted/50 px-2 py-1 text-xs font-medium text-muted-foreground"><span className="sticky left-2">{r.label}</span></td>
                </tr>,
                <tr key={r.label}>
                  <th scope="row" className="sticky left-0 z-10 hidden border-t bg-card p-3 text-left align-top text-xs font-medium text-muted-foreground md:table-cell">{r.label}</th>
                  {items.map((i) => {
                    const win = best != null && r.value?.(i) === best;
                    return (
                      <td key={i.id} className={cn("p-2 align-top tabular-nums md:border-t md:p-3", win && "bg-positive/10")}>
                        {r.show(i)}
                        {win && <span className="mt-0.5 block w-fit rounded-full bg-positive px-1.5 text-[10px] leading-4 font-semibold text-white">melhor</span>}
                      </td>
                    );
                  })}
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
      {onlyDiff && rows.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma diferença nos dados conhecidos.</p>}
    </div>
  );
}
