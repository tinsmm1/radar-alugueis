import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, PartyPopper, Search, TrendingDown } from "lucide-react";
import { AddByLink } from "@/components/import/add-by-link";
import { SyncStatus } from "@/components/import/sync-status";
import { HuntSummary } from "@/components/tracking/hunt-summary";
import { Photo, PropertyCardView, relativeTime } from "@/components/property/card";
import { requireAuth } from "@/auth/session";
import { searchHref, SEARCH_PATH } from "@/domain/filters";
import { brl, pctBp } from "@/domain/money";
import { favoriteIds } from "@/server/favorites";
import { followedDrops, newInRegion, worthTwoBedrooms } from "@/server/queries/home";
import type { PropertyCard } from "@/server/search";

export const metadata = { title: "Início" };
export const dynamic = "force-dynamic";

const REGIONAIS = ["Centro-Sul", "Oeste"];

function Block({ title, count, empty, href, items, favorites }: { title: string; count: number; empty: string; href: string; items: PropertyCard[]; favorites: Set<number> }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          {title} <span className="text-sm font-normal text-muted-foreground">{count.toLocaleString("pt-BR")}</span>
        </h2>
        {count > items.length && (
          <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Ver na busca <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((p) => (
            <li key={p.id}>
              <PropertyCardView p={p} favorite={favorites.has(p.id)} compact />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Home: what is new in the region and what changed in the properties being followed. */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  // Each page verifies the session itself (defence in depth: the layout check alone can be skipped by partial renders).
  await requireAuth();
  const { "bem-vindo": welcome, ...rest } = await searchParams;
  // The search used to live here: old links and bookmarks with filters go to its new address.
  const old = new URLSearchParams();
  for (const [k, v] of Object.entries(rest)) for (const x of [v].flat()) if (x != null && k !== "modo") old.append(k, x);
  if (old.size) redirect(`${SEARCH_PATH}?${old}`);

  const [news, drops, twoBeds] = await Promise.all([newInRegion(), followedDrops(), worthTwoBedrooms()]);
  const favorites = await favoriteIds([...news.fresh, ...news.week, ...twoBeds.map((t) => t.card)].map((p) => p.id));
  return (
    <div className="mx-auto max-w-[1400px] space-y-8 px-4 py-6 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Seu próximo apartamento</h1>
          <p className="text-sm text-muted-foreground">Novidades da região de interesse dentro dos seus critérios: R$ 450.000 a R$ 700.000 e 2 vagas ou mais. Primeiro os de 3 quartos ou mais, pelas melhores notas.</p>
        </div>
        <Link href={SEARCH_PATH} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          <Search className="size-4" /> Buscar imóveis
        </Link>
      </div>

      {welcome === "1" && (
        <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-card p-3 text-sm">
          <PartyPopper className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>
            Senha criada. Para começar, cadastre a tarefa do robô ou carregue os dados de demonstração em{" "}
            <Link href="/admin" className="font-medium text-primary hover:underline">Administração</Link>.
          </p>
        </div>
      )}

      <HuntSummary />
      <section aria-labelledby="adicionar" className="space-y-3 rounded-xl border bg-card p-4">
        <h2 id="adicionar" className="text-sm font-semibold">Adicionar um imóvel pelo link</h2>
        <AddByLink />
        <SyncStatus compact />
      </section>

      {drops.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <TrendingDown className="size-5 text-positive" /> Preço caiu nos que você acompanha
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {drops.map((d) => (
              <li key={d.id}>
                <Link href={`/imovel/${d.id}`} className="flex items-center gap-3 rounded-xl border bg-card p-3 hover:shadow-sm">
                  <Photo src={d.photo} alt="" className="size-16 shrink-0 rounded-lg" />
                  <span className="min-w-0 text-sm">
                    <span className="block font-semibold tabular-nums">
                      {brl(d.priceCents)} <span className="ml-1 text-xs font-medium text-positive">−{pctBp(d.dropBp)}</span>
                    </span>
                    <span className="block truncate">{d.title?.replace(/^\[DEMONSTRAÇÃO\]\s*/, "") ?? "Imóvel"}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[d.neighborhood, relativeTime(d.droppedAt), d.isDemo && "demonstração"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Block title="Novos desde ontem" count={news.freshCount} items={news.fresh} favorites={favorites} href={searchHref({ regionais: REGIONAIS, recentesDias: 1, quartosMin: 3, ordem: "melhor_avaliacao" })} empty="Nenhum apartamento novo de 3 quartos ou mais na região desde ontem. O Radar procura de novo às 6h e às 18h." />
      <Block title="Achados nos últimos 7 dias" count={news.weekCount} items={news.week} favorites={favorites} href={searchHref({ regionais: REGIONAIS, recentesDias: 7, quartosMin: 3, ordem: "melhor_avaliacao" })} empty="Nada mais nesta semana." />
      {twoBeds.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">2 quartos que compensam</h2>
            <p className="text-sm text-muted-foreground">Têm um quarto a menos, mas o preço, a localização ou o estado do imóvel fazem valer a visita.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {twoBeds.map(({ card, reasons }) => (
              <li key={card.id} className="space-y-1.5">
                <PropertyCardView p={card} favorite={favorites.has(card.id)} compact />
                <p className="px-1 text-xs text-muted-foreground">{reasons.join(" · ")}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {news.noParkingCount > 0 && (
        <p className="text-sm">
          <Link href={searchHref({ regionais: REGIONAIS, recentesDias: 7, semVaga: true, ordem: "melhor_avaliacao" })} className="font-medium text-primary hover:underline">
            {news.noParkingCount.toLocaleString("pt-BR")} sem vaga informada
          </Link>{" "}
          <span className="text-muted-foreground">nos últimos 7 dias: vale conferir com o anunciante.</span>
        </p>
      )}
    </div>
  );
}
