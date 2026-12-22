import Link from "next/link";
import { cookies } from "next/headers";
import { CalendarClock, CircleHelp, Sparkles } from "lucide-react";
import { ACCESS_COOKIE, readAccess } from "@/domain/access";
import { STAGE_LABEL, STAGES } from "@/domain/tracking";
import { searchHref } from "@/domain/filters";
import { formatVisit } from "@/domain/visits";
import { cn } from "@/lib/utils";
import { huntOverview } from "@/server/tracking/queries";
import { MarkAccess } from "./mark-access";

/** Home page strip: counts per stage, next visits, visits waiting for an answer and what is new. */
export async function HuntSummary({ className }: { className?: string }) {
  const raw = (await cookies()).get(ACCESS_COOKIE)?.value;
  // eslint-disable-next-line react-hooks/purity -- server component rendered once per request
  const { since } = readAccess(raw, Date.now());
  const o = await huntOverview(since == null ? null : new Date(since));
  return (
    <section aria-label="Resumo da minha busca" className={cn("space-y-2 rounded-xl border bg-card p-3 text-sm", className)}>
      <MarkAccess />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <Link href="/meus-imoveis" className="font-semibold hover:text-primary">Meus imóveis</Link>
        {STAGES.filter((s) => s !== "descartado").map((s) => (
          <Link key={s} href={`/meus-imoveis?etapa=${s}`} className="text-muted-foreground hover:text-foreground">{STAGE_LABEL[s]} <b className="text-foreground tabular-nums">{o.stages[s]}</b></Link>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {o.overdue > 0 && <Link href="/agenda" className="inline-flex items-center gap-1 font-medium text-amber-700 hover:underline"><CircleHelp className="size-4" />{o.overdue === 1 ? "1 visita aguardando resposta: você foi?" : `${o.overdue} visitas aguardando resposta: você foi?`}</Link>}
        {o.next.map((v) => <Link key={v.id} href="/agenda" className="inline-flex max-w-full items-center gap-1 hover:text-primary"><CalendarClock className="size-4 shrink-0 text-primary" /><span className="truncate">{formatVisit(v.at, o.now)}, {v.place.neighborhood ?? v.title}</span></Link>)}
        {!o.next.length && !o.overdue && <Link href="/agenda" className="text-muted-foreground hover:text-foreground">Nenhuma visita agendada</Link>}
        <Link href={searchHref({ ordem: "recentes" })} className="inline-flex items-center gap-1 hover:text-primary"><Sparkles className="size-4 text-primary" />{o.newCount === 0 ? "Nenhum imóvel novo" : o.newCount === 1 ? "1 imóvel novo" : `${o.newCount.toLocaleString("pt-BR")} imóveis novos`} {o.since ? "desde o último acesso" : "nas últimas 24 horas"}</Link>
      </div>
    </section>
  );
}
