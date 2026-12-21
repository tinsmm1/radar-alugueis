import Link from "next/link";
import { CalendarDays, Route } from "lucide-react";
import { requireAuth } from "@/auth/session";
import { AgendaItem } from "@/components/tracking/agenda-item";
import { Button } from "@/components/ui/button";
import { AGENDA_LABEL, agendaGroup, dayKey, dayRouteUrl, formatVisit, type AgendaGroup } from "@/domain/visits";
import { agenda, type AgendaVisit } from "@/server/tracking/queries";

export const metadata = { title: "Agenda de visitas" };
export const dynamic = "force-dynamic";

const ORDER: AgendaGroup[] = ["atrasada", "hoje", "semana", "depois"];

function byDay(visits: AgendaVisit[]): Array<[string, AgendaVisit[]]> {
  const days = new Map<string, AgendaVisit[]>();
  for (const v of visits) days.set(dayKey(v.at), [...(days.get(dayKey(v.at)) ?? []), v]);
  return [...days];
}

function Group({ group, visits, now }: { group: AgendaGroup; visits: AgendaVisit[]; now: Date }) {
  if (!visits.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">{AGENDA_LABEL[group]} <span className="font-normal text-muted-foreground">({visits.length})</span></h2>
      {byDay(visits).map(([day, list]) => {
        const route = group === "atrasada" ? null : dayRouteUrl(list.map((v) => v.place));
        return (
          <div key={day} className="space-y-2">
            {route && (
              <a href={route} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-accent">
                <Route className="size-4 text-primary" /> Rota das {list.length} visitas de {formatVisit(list[0].at, now).split(" às ")[0]}
              </a>
            )}
            <ul className="space-y-2">{list.map((v) => <AgendaItem key={v.id} v={v} now={now} />)}</ul>
          </div>
        );
      })}
    </section>
  );
}

export default async function AgendaPage() {
  await requireAuth();
  const { pending, past, now } = await agenda();
  const groups = Map.groupBy(pending, (v) => agendaGroup(v.at, now));
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Agenda de visitas</h1>
          <p className="text-sm text-muted-foreground">Horários de Brasília. Agende pela página do imóvel ou em Meus imóveis.</p>
        </div>
        <Button asChild variant="outline" className="h-9"><Link href="/meus-imoveis">Meus imóveis</Link></Button>
      </div>
      {pending.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed bg-card px-6 py-12 text-center">
          <CalendarDays className="size-9 text-muted-foreground" />
          <p className="font-medium">Nenhuma visita agendada</p>
        </div>
      )}
      {ORDER.map((g) => <Group key={g} group={g} visits={groups.get(g) ?? []} now={now} />)}
      {past.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Visitas feitas</h2>
          <ul className="space-y-2">{past.map((v) => <AgendaItem key={v.id} v={v} now={now} />)}</ul>
        </section>
      )}
    </div>
  );
}
