import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { ZAP_ORIGIN } from "@/domain/zap-favorites";
import { FolderStage } from "./folder-stage";
import { importStatus, type FolderStatus } from "@/server/queries/import-status";

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const n = (v: number, one: string, many: string) => `${v.toLocaleString("pt-BR")} ${v === 1 ? one : many}`;

function Folder({ f }: { f: FolderStatus }) {
  return (
    <li className="rounded-lg border p-3.5 text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <b>Pasta {f.name}</b>
        <span className="text-xs text-muted-foreground">{when.format(f.at)}</span>
      </p>
      <p className="mt-1 text-muted-foreground">
        {n(f.total, "imóvel lido", "imóveis lidos")}, {n(f.saved, "no Radar", "no Radar")} ({n(f.created, "novo", "novos")}, {n(f.updated, "atualizado", "atualizados")}). Detalhes completos em {f.details.toLocaleString("pt-BR")}.
      </p>
      {!f.complete && <p className="mt-1 text-amber-800">Não deu para confirmar se a pasta tem mais imóveis. Por isso esta leitura não aponta os que saíram dos favoritos.</p>}
      <FolderStage id={f.id} initial={f.stage} />
      {f.excluded.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer font-medium">{n(f.excluded.length, "anúncio ficou", "anúncios ficaram")} de fora</summary>
          <ul className="mt-1.5 space-y-1 text-muted-foreground">
            {f.excluded.map((e) => <li key={e.id}><a href={e.url} target="_blank" rel="noreferrer" className="text-foreground hover:underline">{e.title}</a>: {e.reason}</li>)}
          </ul>
        </details>
      )}
      {f.removed.length > 0 && (
        <details className="mt-2" open>
          <summary className="cursor-pointer font-medium">Saíram dos favoritos do ZAP ({f.removed.length.toLocaleString("pt-BR")})</summary>
          <ul className="mt-1.5 space-y-1 text-muted-foreground">
            {f.removed.map((r) => <li key={r.id}>{r.propertyId != null ? <Link href={`/imovel/${r.propertyId}`} className="text-foreground hover:underline">{r.title}</Link> : r.title}, notado em {when.format(r.at)}</li>)}
          </ul>
          <p className="mt-1.5 text-xs text-muted-foreground">Eles continuam no Radar. Descarte pelo acompanhamento se não interessarem mais.</p>
        </details>
      )}
    </li>
  );
}

/** Last sync of the ZAP favourites. `compact`: one line, for the home page. */
export async function SyncStatus({ compact = false }: { compact?: boolean }) {
  const s = await importStatus();
  if (compact) {
    const saved = s.folders.reduce((a, f) => a + f.saved, 0);
    const removed = s.folders.reduce((a, f) => a + f.removed.length, 0);
    return (
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
        <RefreshCw className="size-4" aria-hidden />
        {s.lastSyncAt ? <>Favoritos do ZAP sincronizados em {when.format(s.lastSyncAt)}: {n(saved, "imóvel", "imóveis")}{removed > 0 && `, ${n(removed, "saiu", "saíram")} dos favoritos`}.</> : "Favoritos do ZAP ainda não sincronizados."}
        <Link href="/importar" className="font-medium text-primary hover:underline">{s.lastSyncAt ? "Ver e sincronizar" : "Como sincronizar"}</Link>
      </p>
    );
  }
  if (!s.lastSyncAt) {
    return <p className="text-sm text-muted-foreground">Nenhuma sincronização ainda. Abra uma pasta em <a href={`${ZAP_ORIGIN}/favoritos/`} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Favoritos do ZAP</a> e clique no botão.</p>;
  }
  return <ul className="grid gap-3 lg:grid-cols-2">{s.folders.map((f) => <Folder key={f.id} f={f} />)}</ul>;
}
