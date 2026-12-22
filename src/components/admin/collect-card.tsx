import { formatDateTime } from "@/server/queries/admin";
import type { BulkSourceView, CollectOverview } from "@/server/queries/collect";
import { Empty, Pill, Section, Stat } from "./ui";

const int = (n: number) => n.toLocaleString("pt-BR");
const usd = (n: number) => `US$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MODE = { varredura: "Varredura completa", abrangente: "Varredura sem o filtro de vagas", novidades: "Novidades do dia" } as const;

function sweepText(s: BulkSourceView["sweep"]): { value: string; hint: string } {
  if (!s) return { value: "Ainda não feita", hint: "começa na próxima coleta" };
  const total = s.pending.length + s.done.length + s.failed.length;
  if (!s.finishedAt) return { value: "Em andamento", hint: `${s.done.length} de ${total} etapas, desde ${formatDateTime(s.startedAt)}` };
  const read = int(s.done.reduce((a, d) => a + d.count, 0));
  return s.complete ? { value: formatDateTime(s.finishedAt), hint: `${read} anúncios lidos` } : { value: "Incompleta", hint: `${s.failed.length} bairro(s) sem resposta; nenhum anúncio foi dado como retirado` };
}

function SourceBlock({ s, nextRun }: { s: BulkSourceView; nextRun: Date }) {
  const sweep = sweepText(s.sweep);
  const empty = s.sweep?.finishedAt ? s.sweep.done.filter((d) => d.count === 0 && d.segment !== "lancamentos").map((d) => d.bairro) : [];
  const failed = s.sweep?.finishedAt ? s.sweep.failed.map((d) => d.bairro) : [];
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">{s.name}</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Última varredura completa" value={sweep.value} hint={sweep.hint} />
        <Stat label="Crédito usado no ciclo" value={s.credit ? usd(s.credit.usedUsd) : "n/d"} hint={s.credit ? `teto de ${usd(s.credit.budgetUsd)}, visto em ${formatDateTime(s.credit.at)}` : "aparece depois da primeira coleta"} />
        <Stat label="Crédito restante" value={s.credit ? usd(s.credit.leftUsd) : "n/d"} hint={s.credit ? `renova em ${formatDateTime(s.credit.cycleEnd)}` : undefined} />
      </div>
      {s.run && (
        <p className="text-sm text-muted-foreground">
          Última execução: {MODE[s.run.mode]}, iniciada em {formatDateTime(s.run.startedAt)}. {s.run.ingested ? `${int(s.run.stats.fetched)} lidos, ${int(s.run.stats.created)} novos, ${int(s.run.stats.priceChanges)} com preço alterado, ${int(s.run.stats.skipped)} fora dos filtros.` : `${int(s.run.offset)} anúncios lidos até agora.`}
        </p>
      )}
      <p className="rounded-lg border bg-accent/40 p-3 text-sm">
        <span className="font-medium">Próxima coleta, {formatDateTime(nextRun)}: </span>
        {s.next ?? s.note ?? "ler a tarefa do Apify e iniciar a execução do dia."}
      </p>
      {failed.length > 0 && <p className="text-sm text-amber-800">Sem resposta na última varredura: {failed.join(", ")}.</p>}
      {empty.length > 0 && <p className="text-sm text-muted-foreground">Sem nenhum anúncio na última varredura: {empty.join(", ")}.</p>}
    </div>
  );
}

/** Bulk collection at a glance: base by bairro, last sweep, news of the day, credit and next run. */
export function CollectCard({ data }: { data: CollectOverview }) {
  return (
    <Section title="Coleta" description="A região inteira é varrida e, nos outros dias, só as novidades são buscadas, sempre dentro do crédito grátis do Apify. Só uma varredura completa pode indicar que um anúncio saiu do ar.">
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Stat label="Imóveis à venda na base" value={int(data.total)} hint={`${int(data.byBairro.length)} bairros`} />
          <Stat label="Novos hoje" value={int(data.newToday)} />
        </div>
        {data.sources.map((s) => (
          <SourceBlock key={s.id} s={s} nextRun={data.nextRun} />
        ))}
        {!data.sources.length && <Empty>Nenhuma fonte do Apify ativa. Cadastre uma em Fontes.</Empty>}
        {data.byBairro.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Imóveis por bairro</summary>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {data.byBairro.map((b) => (
                <li key={b.name} className="flex items-center justify-between gap-2 border-b py-1">
                  <span className="truncate">{b.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {int(b.active)}
                    <Pill>{int(b.three)} com 3 quartos ou mais</Pill>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Section>
  );
}
