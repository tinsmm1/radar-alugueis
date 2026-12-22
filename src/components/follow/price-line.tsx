import { TrendingDown, TrendingUp } from "lucide-react";
import { brl, pctBp } from "@/domain/money";
import { changeOf, checkedLabel, condoText, daysSince, STALE_CHECK_DAYS, type PriceFollow } from "@/domain/price-follow";
import { cn } from "@/lib/utils";

const date = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

/** Price change since he started following, last check and condo fee change. */
export function PriceLine({ follow: f, now, className }: { follow: PriceFollow; now: Date; className?: string }) {
  const change = changeOf(f.startCents, f.currentCents);
  const condo = condoText(f);
  const down = change != null && change.cents < 0;
  return (
    <div className={cn("space-y-0.5 text-xs text-muted-foreground", className)}>
      {change && change.cents !== 0 ? (
        <p className={cn("flex items-center gap-1 font-medium", down ? "text-emerald-700" : "text-foreground")}>
          {down ? <TrendingDown className="size-3.5 shrink-0" aria-hidden /> : <TrendingUp className="size-3.5 shrink-0" aria-hidden />}
          <span>{down ? "Baixou" : "Subiu"} {brl(Math.abs(change.cents))} ({pctBp(Math.abs(change.bp))}) desde que você acompanha</span>
        </p>
      ) : (
        change && <p>Mesmo preço desde {date(f.since)}</p>
      )}
      {f.lastDrop && (!down || f.lastDrop.cents !== -change.cents) && <p className="text-emerald-700">Última baixa: {brl(f.lastDrop.cents)} em {date(f.lastDrop.at)}</p>}
      {condo && <p>{condo}</p>}
      <p className={cn(daysSince(f.checkedAt, now) >= STALE_CHECK_DAYS && "text-amber-700")}><span className="inline-block first-letter:uppercase">{checkedLabel(f.checkedAt, now)}</span></p>
    </div>
  );
}

/** Solid badge of a drop he has not seen yet. */
export function UnseenDropBadge({ cents, className }: { cents: number | null | undefined; className?: string }) {
  if (!cents) return null;
  return <span className={cn("inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm", className)}><TrendingDown className="size-3" aria-hidden />Baixou {brl(cents)}</span>;
}
