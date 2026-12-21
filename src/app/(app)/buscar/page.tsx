import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { FilterPanel } from "@/components/search/filter-panel";
import { SearchBox } from "@/components/search/search-box";
import { StatsBar } from "@/components/search/stats-bar";
import { Toolbar } from "@/components/search/toolbar";
import { FilterMemory } from "@/components/search/filter-memory";
import { Workspace } from "@/components/search/workspace";
import { filterFromParams } from "@/domain/filters";
import { updateInfo } from "@/server/dashboard";
import { favoriteIds } from "@/server/favorites";
import { facets, searchProperties } from "@/server/search";
import { requireAuth } from "@/auth/session";

export const metadata = { title: "Buscar imóveis" };

function toParams(sp: Record<string, string | string[] | undefined>): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v != null ? [v] : []) p.append(k, x);
  return p;
}

export default async function SearchPage({ searchParams }: PageProps<"/buscar">) {
  // Each page verifies the session itself (defence in depth: the layout check alone can be skipped by partial renders).
  await requireAuth();
  const params = toParams(await searchParams);
  const filter = filterFromParams(params);
  const page = Math.max(1, Math.min(500, Number(params.get("pagina")) || 1));
  const [{ items, stats, pages }, fac, update] = await Promise.all([searchProperties(filter, page), facets(), updateInfo()]);
  const fav = await favoriteIds(items.map((i) => i.id));
  const demo = items.some((i) => i.isDemo) || fac.fontes.some((k) => k.startsWith("demo"));
  const empty = stats.total === 0 && fac.bairros.length === 0;

  return (
    <div className="flex">
      <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-[300px] shrink-0 overflow-y-auto border-r bg-card px-4 pt-3 pb-10 xl:block" aria-label="Filtros">
        <FilterPanel facets={fac} />
      </aside>
      <div className="min-w-0 flex-1">
        <div className="space-y-3 border-b bg-gradient-to-b from-accent/50 to-background px-4 pt-4 pb-3 lg:px-6">
          {demo && params.get("vista") !== "mapa" && (
            <div className="flex items-start gap-2 rounded-xl border border-demo/30 bg-demo/8 px-3 py-2 text-xs text-foreground/80">
              <FlaskConical className="mt-px size-3.5 shrink-0 text-demo" />
              <p>
                Há <strong>dados de demonstração</strong> nesta base: são anúncios fictícios, marcados com o selo &ldquo;Demonstração&rdquo;, só para mostrar a interface. Remova-os em{" "}
                <Link href="/admin" className="font-medium text-demo hover:underline">
                  Administração
                </Link>{" "}
                quando conectar fontes reais.
              </p>
            </div>
          )}
          <SearchBox bairros={fac.bairros} regionais={fac.regionais} />
          <StatsBar stats={stats} update={update} className={params.get("vista") === "mapa" ? "max-md:hidden" : undefined} />
          <Toolbar total={stats.total} noParking={stats.noParking} facets={fac} />
        </div>
        {empty ? (
          <div className="mx-auto max-w-xl px-4 py-16 text-center">
            <p className="text-lg font-semibold">Ainda não há apartamentos na base</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Os anúncios chegam do robô de coleta, de feeds de imobiliárias, de planilhas e do que você importar. Confira as fontes em Administração.
            </p>
            <Link href="/admin" className="mt-5 inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              Conectar fontes
            </Link>
          </div>
        ) : (
          <>
            <FilterMemory />
            <Workspace items={items} favorites={[...fav]} total={stats.total} pages={pages} />
          </>
        )}
      </div>
    </div>
  );
}
