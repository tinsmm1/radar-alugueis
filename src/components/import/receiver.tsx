"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ListingDraft } from "@/domain/extract-listing";
import { ZAP_ORIGIN, type Excluded } from "@/domain/zap-favorites";
import { FINISHED, HELLO, NEEDS_LOGIN } from "@/lib/bookmarklet";
import { batches, messageSchema, LISTS_ABOVE, missingMessage, NUMBERS_BATCH, OPEN_PER_CLICK, type ItemsMessage, type NumbersMessage } from "@/lib/import-messages";
import { finishFavoritesSync, importFavoritesBatch, listPendingNumbers, previewPage, saveNumbers } from "@/server/actions/import";
import { DraftForm } from "./draft-form";
import { FolderStage } from "./folder-stage";

type Done = { id: string; name: string; total: number; saved: number; created: number; updated: number; removed: number; excluded: Excluded[]; complete: boolean; note: string; stage: string };
type State =
  | { kind: "esperando" }
  | { kind: "sem-ligacao" }
  | { kind: "calado" }
  | { kind: "lendo"; name: string | null; text: string; done: number; total: number }
  | { kind: "salvando"; name: string; done: number; total: number }
  | { kind: "previa"; draft: ListingDraft }
  | { kind: "erro"; text: string; retry?: ItemsMessage }
  | { kind: "numeros"; read: number; completed: number; asked: number; opened: number; left: number; note: string; over: boolean }
  | { kind: "salvo"; propertyId: number | null; created: boolean }
  | { kind: "pronto"; result: Done };

/** Silence longer than this means the portal's page was closed or cut off. */
const SILENCE_MS = 60_000;

const openerOf = () => window.opener as Window | null;

export function Receiver({ logged, from }: { logged: boolean; from: string | null }) {
  const [state, setState] = useState<State>({ kind: "esperando" });
  const busy = useRef(false);
  const queue = useRef(Promise.resolve());
  const tell = useCallback((text: string) => {
    if (from) openerOf()?.postMessage(text, from);
  }, [from]);

  const save = useCallback(async (m: ItemsMessage) => {
    const total = m.itens.length;
    const sum = { accepted: [] as string[], excluded: [] as Excluded[], created: 0, updated: 0 };
    setState({ kind: "salvando", name: m.pasta.name, done: 0, total });
    try {
      let done = 0;
      for (const items of batches(m.itens)) {
        const res = await importFavoritesBatch({ folder: m.pasta, items });
        if (!res.ok) return setState({ kind: "erro", text: res.error, retry: m });
        sum.accepted.push(...res.data.accepted);
        sum.excluded.push(...res.data.excluded);
        sum.created += res.data.created;
        sum.updated += res.data.updated;
        done += items.length;
        setState({ kind: "salvando", name: m.pasta.name, done, total });
      }
      const end = await finishFavoritesSync({ folder: m.pasta, seen: m.itens.map((i) => i.id), complete: m.completo, details: m.itens.filter((i) => i.page).length, ...sum });
      if (!end.ok) return setState({ kind: "erro", text: end.error, retry: m });
      setState({ kind: "pronto", result: { id: m.pasta.id, name: m.pasta.name, total, saved: sum.accepted.length, created: sum.created, updated: sum.updated, removed: end.data.removed, excluded: sum.excluded, complete: m.completo, note: m.aviso, stage: end.data.stage } });
      tell(FINISHED);
    } catch {
      setState({ kind: "erro", text: "A conexão com o Radar falhou. Tente salvar de novo.", retry: m });
    }
  }, [tell]);

  const total = useRef({ read: 0, completed: 0, asked: 0, opened: 0, left: 0 });
  const start = useCallback(async () => {
    const res = await listPendingNumbers().catch(() => null);
    if (!res?.ok || !from) return setState({ kind: "erro", text: res && !res.ok ? res.error : "A conexão com o Radar falhou. Clique no botão de novo na página do ZAP." });
    const t = total.current;
    const lists = res.data.length > LISTS_ABOVE;
    if (!res.data.length) {
      setState({ kind: "numeros", ...t, note: "", over: true });
      return tell(FINISHED);
    }
    const ids = lists ? [] : res.data.slice(0, OPEN_PER_CLICK);
    if (!lists) {
      t.asked = ids.length;
      t.left = res.data.length - ids.length;
    }
    setState({ kind: "numeros", ...t, note: "", over: false });
    openerOf()?.postMessage(missingMessage(ids, lists), from);
  }, [from, tell]);
  const numbers = useCallback(async (m: NumbersMessage) => {
    const t = total.current;
    t.read += m.itens.length;
    if (t.asked) t.opened += m.vistos.length;
    const show = (over: boolean) => setState({ kind: "numeros", ...t, note: m.aviso, over });
    show(false);
    for (let i = 0; i === 0 || i < m.itens.length; i += NUMBERS_BATCH) {
      const res = await saveNumbers({ items: m.itens.slice(i, i + NUMBERS_BATCH), seen: i ? [] : m.vistos }).catch(() => null);
      if (!res?.ok) return setState({ kind: "erro", text: res ? res.error : "A conexão com o Radar falhou. Clique no botão de novo na página do ZAP." });
      t.completed += res.data.completed;
      show(false);
    }
    if (!t.asked && !m.fim) {
      // The lists are read: the ads they left out are opened one by one.
      const res = await listPendingNumbers().catch(() => null);
      if (res?.ok && res.data.length && from) {
        const ids = res.data.slice(0, OPEN_PER_CLICK);
        t.asked = ids.length;
        t.left = res.data.length - ids.length;
        openerOf()?.postMessage(missingMessage(ids), from);
        return show(false);
      }
    } else if (!m.fim) return;
    show(true);
    tell(FINISHED);
  }, [from, tell]);

  useEffect(() => {
    const opener = openerOf();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const quiet = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setState((s) => (s.kind === "esperando" || s.kind === "lendo" ? { kind: "calado" } : s)), SILENCE_MS);
    };
    const handle = async (ev: MessageEvent) => {
      if (!opener || ev.source !== opener || ev.origin !== from || busy.current) return;
      const res = messageSchema.safeParse(ev.data);
      if (!res.success) return;
      const m = res.data;
      quiet();
      if (m.tipo === "inicio") setState({ kind: "lendo", name: m.pasta.name, text: "Lendo a pasta", done: 0, total: 0 });
      else if (m.tipo === "progresso") setState((s) => ({ kind: "lendo", name: s.kind === "lendo" ? s.name : null, text: m.texto, done: m.feitos, total: m.total }));
      else if (m.tipo === "erro") setState({ kind: "erro", text: m.texto });
      else if (m.tipo === "itens") {
        // Only the favourites of the ZAP are saved without a click.
        if (ev.origin !== ZAP_ORIGIN) return;
        busy.current = true;
        await save(m);
      } else if (m.tipo === "enderecos") {
        if (ev.origin === ZAP_ORIGIN) await start();
      } else if (m.tipo === "numeros") {
        if (ev.origin !== ZAP_ORIGIN) return;
        // One message at a time, in order: each one is saved before the next.
        queue.current = queue.current.then(() => numbers(m));
      } else {
        busy.current = true;
        setState({ kind: "lendo", name: null, text: "Organizando os dados da página", done: 0, total: 0 });
        const r = await previewPage(m.pagina).catch(() => null);
        if (r?.ok) tell(FINISHED);
        setState(r?.ok ? { kind: "previa", draft: r.data } : { kind: "erro", text: r ? r.error : "A conexão com o Radar falhou. Clique no botão de novo na página do anúncio." });
      }
    };
    const receive = (ev: MessageEvent) => void handle(ev);
    if (!opener || !from) {
      const t = setTimeout(() => setState({ kind: "sem-ligacao" }), 0);
      return () => clearTimeout(t);
    }
    if (!logged) {
      opener.postMessage(NEEDS_LOGIN, from);
      return;
    }
    window.addEventListener("message", receive);
    opener.postMessage(HELLO, from);
    quiet();
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
    };
  }, [from, logged, numbers, save, start, tell]);

  if (state.kind === "sem-ligacao") {
    return (
      <Card title="Esta janela não recebeu nada">
        <p>Ela precisa ser aberta pelo botão <b>Enviar para o Radar</b>, e a página de origem não está ligada a ela. Alguns sites cortam essa ligação.</p>
        <p className="mt-2">Nesse caso, copie o link do anúncio e cole na página Importar.</p>
        <Button asChild className="mt-4"><Link href="/importar">Abrir Importar</Link></Button>
      </Card>
    );
  }
  if (!logged) {
    return (
      <Card title="Entre no Radar para continuar">
        <p>A sua sessão terminou. Entre nesta mesma janela: os dados continuam esperando na outra aba e chegam logo depois.</p>
        <Button asChild className="mt-4"><a href={`/login?next=${encodeURIComponent(`/receber?de=${encodeURIComponent(from ?? "")}`)}`}>Entrar</a></Button>
      </Card>
    );
  }
  return <View state={state} retry={(m) => void save(m)} onSaved={(r) => setState({ kind: "salvo", ...r })} />;
}

function Card({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5 text-sm shadow-xs" aria-live="polite">
      <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
      <div className="mt-2 text-muted-foreground">{children}</div>
    </section>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  if (!total) return <Loader2 className="mt-3 size-5 animate-spin" aria-hidden />;
  return (
    <>
      <progress className="mt-3 h-2 w-full accent-primary" value={done} max={total} aria-label="Andamento" />
      <p className="mt-1">{done.toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")}</p>
    </>
  );
}

function View({ state, retry, onSaved }: { state: Exclude<State, { kind: "sem-ligacao" }>; retry: (m: ItemsMessage) => void; onSaved: (r: { propertyId: number | null; created: boolean }) => void }) {
  switch (state.kind) {
    case "esperando":
      return <Card title="Conectando com a outra aba"><Progress done={0} total={0} /></Card>;
    case "calado":
      return <Card title="A outra aba parou de responder"><p>Confira se a página do portal continua aberta e clique de novo no botão. Se o site cortou a ligação entre as janelas, copie o link do anúncio e cole na página Importar.</p><Button asChild className="mt-4"><Link href="/importar">Abrir Importar</Link></Button></Card>;
    case "lendo":
      return <Card title={state.name ? `Pasta ${state.name}` : "Lendo a página"}><p>{state.text}. Deixe a outra aba aberta.</p><Progress done={state.done} total={state.total} /></Card>;
    case "salvando":
      return <Card title={`${state.total.toLocaleString("pt-BR")} ${state.total === 1 ? "imóvel" : "imóveis"} na pasta ${state.name}`}><p>Salvando no Radar.</p><Progress done={state.done} total={state.total} /></Card>;
    case "numeros":
      return (
        <Card title={state.over ? "Endereços completados" : "Completando os endereços"}>
          <p>{state.read.toLocaleString("pt-BR")} {state.read === 1 ? "anúncio" : "anúncios"} com número no ZAP nesta leitura. <b className="text-foreground">{state.completed.toLocaleString("pt-BR")}</b> {state.completed === 1 ? "imóvel ganhou" : "anúncios do Radar ganharam"} o número.</p>
          {state.note && <p className="mt-2 text-amber-800">{state.note} O que foi lido está salvo. Tente de novo mais tarde para completar.</p>}
          {state.over && state.left > 0 && <p className="mt-2">Ainda faltam {state.left.toLocaleString("pt-BR")} anúncios para conferir. Clique no botão de novo mais tarde.</p>}
          {!state.over && state.asked > 0 && <p className="mt-2">Abrindo os anúncios que a lista não trouxe. Deixe a aba do ZAP aberta.</p>}
          {!state.over && <Progress done={state.opened} total={state.asked} />}
        </Card>
      );
    case "erro":
      return <Card title="Não deu certo"><p role="alert">{state.text}</p>{state.retry && <Button className="mt-4" onClick={() => retry(state.retry!)}>Tentar salvar de novo</Button>}</Card>;
    case "previa":
      return <section className="rounded-xl border bg-card p-5 shadow-xs"><h1 className="mb-1 text-lg font-semibold tracking-tight">Confira antes de salvar</h1><p className="mb-4 truncate text-sm text-muted-foreground">{state.draft.url}</p><DraftForm draft={state.draft} onSaved={onSaved} /></section>;
    case "salvo":
      return <Card title={state.created ? "Imóvel salvo em Em análise" : "Imóvel atualizado"}><p>Você já pode fechar esta janela.</p>{state.propertyId != null && <Button asChild className="mt-4"><Link href={`/imovel/${state.propertyId}`}>Abrir o imóvel</Link></Button>}</Card>;
    case "pronto": {
      const r = state.result;
      return (
        <Card title={`Pasta ${r.name} sincronizada`}>
          <p><b className="text-foreground">{r.saved.toLocaleString("pt-BR")} de {r.total.toLocaleString("pt-BR")}</b> imóveis no Radar: {r.created.toLocaleString("pt-BR")} {r.created === 1 ? "novo" : "novos"} e {r.updated.toLocaleString("pt-BR")} {r.updated === 1 ? "atualizado" : "atualizados"}. A análise de localização continua sozinha.</p>
          {r.note && <p className="mt-2 text-amber-800">{r.note} Entraram os dados dos cartões.</p>}
          {!r.complete && <p className="mt-2 text-amber-800">Os {r.total.toLocaleString("pt-BR")} imóveis lidos estão salvos. Só não deu para confirmar se a pasta tem mais. Compare com o total que aparece no ZAP.</p>}
          {r.removed > 0 && <p className="mt-2">{r.removed.toLocaleString("pt-BR")} {r.removed === 1 ? "imóvel saiu" : "imóveis saíram"} dos favoritos do ZAP. Nada foi apagado do Radar.</p>}
          {r.excluded.length > 0 && <div className="mt-3"><p className="font-medium text-foreground">Ficaram de fora:</p><ul className="mt-1 list-disc space-y-1 pl-5">{r.excluded.map((e) => <li key={e.id}><a href={e.url} target="_blank" rel="noreferrer" className="hover:underline">{e.title}</a>: {e.reason}</li>)}</ul></div>}
          <FolderStage id={r.id} initial={r.stage} />
          <Button asChild className="mt-4"><Link href="/importar">Ver a sincronização</Link></Button>
        </Card>
      );
    }
  }
}
