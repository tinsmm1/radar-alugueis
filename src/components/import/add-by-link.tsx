"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ListingDraft } from "@/domain/extract-listing";
import { previewLink } from "@/server/actions/import";
import { DraftForm, emptyDraft } from "./draft-form";

type State =
  | { kind: "vazio" }
  | { kind: "erro"; text: string }
  | { kind: "recusado"; text: string; url: string }
  | { kind: "previa"; draft: ListingDraft; manual: boolean }
  | { kind: "salvo"; propertyId: number | null; created: boolean };

/** Paste a link, check what was read, save. Self-contained: place it on any page. */
export function AddByLink({ initialUrl = "", className }: { initialUrl?: string; className?: string }) {
  const [url, setUrl] = useState(initialUrl);
  const [state, setState] = useState<State>({ kind: "vazio" });
  const [pending, start] = useTransition();
  const router = useRouter();
  const read = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const res = await previewLink(url);
      if (!res.ok) setState({ kind: "erro", text: res.error });
      else if (res.data.status === "recusado") setState({ kind: "recusado", text: res.data.reason, url: res.data.url });
      else setState({ kind: "previa", draft: res.data.draft, manual: false });
    });
  };
  return (
    <div className={className}>
      <form onSubmit={read} className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoComplete="off" required maxLength={2000} aria-label="Link do anúncio" placeholder="Cole aqui o link do anúncio" className="pl-8" />
        </div>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />}{pending ? "Lendo o anúncio" : "Ler anúncio"}</Button>
      </form>
      <div aria-live="polite">
        {state.kind === "erro" && <p role="alert" className="mt-3 text-sm text-destructive">{state.text}</p>}
        {state.kind === "recusado" && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="font-medium">{state.text}</p>
            <p className="mt-1">Isso é comum em portais grandes. Abra o anúncio no navegador e use o botão <b>Enviar para o Radar</b>, ou preencha os dados à mão.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline"><a href={state.url} target="_blank" rel="noreferrer">Abrir o anúncio</a></Button>
              <Button asChild size="sm" variant="outline"><Link href="/importar#botao">Como usar o botão</Link></Button>
              <Button size="sm" onClick={() => setState({ kind: "previa", draft: emptyDraft(state.url), manual: true })}>Preencher à mão</Button>
            </div>
          </div>
        )}
        {state.kind === "previa" && (
          <div className="mt-4 rounded-xl border bg-background p-4">
            <h3 className="mb-3 text-sm font-semibold">{state.manual ? "Dados do anúncio" : "Confira o que foi lido"}</h3>
            <DraftForm key={state.draft.url} draft={state.draft} onCancel={() => setState({ kind: "vazio" })} onSaved={(r) => { setState({ kind: "salvo", ...r }); setUrl(""); router.refresh(); }} />
          </div>
        )}
        {state.kind === "salvo" && (
          <p className="mt-3 text-sm font-medium text-emerald-700">
            {state.created ? "Imóvel salvo em Em análise." : "Este link já estava no Radar: os dados foram atualizados."}{" "}
            {state.propertyId != null && <Link href={`/imovel/${state.propertyId}?modo=compra`} className="text-primary hover:underline">Abrir o imóvel</Link>}
          </p>
        )}
      </div>
    </div>
  );
}
