import Link from "next/link";
import { requireAuth } from "@/auth/session";
import { Section } from "@/components/admin/ui";
import { AddByLink } from "@/components/import/add-by-link";
import { BookmarkletButton } from "@/components/import/bookmarklet-button";
import { SyncStatus } from "@/components/import/sync-status";
import { ZAP_ORIGIN } from "@/domain/zap-favorites";

export const metadata = { title: "Importar" };
export const dynamic = "force-dynamic";
/** Server actions of this page analyse what was saved after answering. */
export const maxDuration = 60;

const kbd = "rounded border bg-muted px-1.5 py-0.5 font-mono text-xs";

export default async function ImportPage({ searchParams }: PageProps<"/importar">) {
  await requireAuth();
  const { link } = await searchParams;
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 lg:px-6 lg:py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Trazer imóveis</h1>
        <p className="mt-1 text-sm text-muted-foreground">Sincronize as pastas de favoritos do ZAP com um botão no navegador ou cole o link de qualquer anúncio.</p>
      </div>
      <Section title="Colar um link" description="O Radar lê a página, mostra os dados para você conferir e só salva quando você confirmar.">
        <AddByLink initialUrl={typeof link === "string" ? link.slice(0, 2000) : ""} />
      </Section>
      <div id="botao" className="scroll-mt-20">
        <Section title="Botão Enviar para o Radar" description="Fica na barra de favoritos do navegador e funciona no Chrome e no Comet, no computador.">
          <BookmarkletButton />
          <div className="mt-5 grid gap-6 text-sm md:grid-cols-2">
            <div>
              <h3 className="font-semibold">Instalar (uma vez só)</h3>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-muted-foreground">
                <li>Mostre a barra de favoritos: <kbd className={kbd}>⌘ Shift B</kbd> no Mac ou <kbd className={kbd}>Ctrl Shift B</kbd> no Windows. O atalho é o mesmo no Chrome e no Comet.</li>
                <li>Arraste o botão <b className="text-foreground">Enviar para o Radar</b> acima até a barra e solte.</li>
                <li>Se não conseguir arrastar: clique em <b className="text-foreground">Copiar código</b>, clique com o botão direito na barra, escolha <b className="text-foreground">Adicionar página</b>, dê o nome Enviar para o Radar e cole o código no campo do endereço (URL).</li>
                <li>No primeiro uso, se o navegador bloquear a janela do Radar, clique no aviso de pop-up ao lado do endereço e escolha <b className="text-foreground">Sempre permitir</b>.</li>
              </ol>
            </div>
            <div>
              <h3 className="font-semibold">Usar</h3>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-muted-foreground">
                <li>Entre no ZAP e abra <a href={`${ZAP_ORIGIN}/favoritos/`} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Favoritos</a>.</li>
                <li>Abra uma pasta, por exemplo Visitar, e clique no botão. O Radar passa por todas as páginas da pasta e lê cada anúncio, com calma. Deixe a aba do ZAP aberta até terminar.</li>
                <li>A pasta <b className="text-foreground">Visitar</b> entra como Quero visitar. As outras entram como Em análise. O que você já acompanha não muda de etapa.</li>
                <li>Para completar o <b className="text-foreground">número dos endereços</b>, abra <a href={`${ZAP_ORIGIN}/venda/apartamentos/mg+belo-horizonte/`} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">qualquer busca de venda do ZAP</a> e clique no botão. Ele passa pelos seus bairros sozinho.</li>
                <li>Repita em cada pasta. Para um anúncio avulso, de qualquer site, abra o anúncio e clique no mesmo botão.</li>
              </ol>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Só entram apartamentos, coberturas e áreas privativas à venda. Preço, tamanho e bairro não limitam os seus favoritos. Se o ZAP recusar os detalhes, o Radar para de pedir e usa os dados dos cartões.</p>
        </Section>
      </div>
      <Section title="Favoritos do ZAP" description="Última sincronização de cada pasta.">
        <SyncStatus />
      </Section>
      <p className="text-sm text-muted-foreground">Prefere digitar tudo ou enviar uma planilha? Use <Link href="/admin/importar" className="font-medium text-primary hover:underline">cadastro manual e planilha</Link>.</p>
    </div>
  );
}
