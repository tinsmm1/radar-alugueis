import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Copy, ExternalLink, FlaskConical, MapPin } from "lucide-react";
import { EvChargerBadge, DemoBadge, DropBadge, OpportunityBadges, ParkingBadge, PrecisionBadge, RiskBadge } from "@/components/property/badges";
import { CompareButton } from "@/components/property/compare-button";
import { FavoriteButton } from "@/components/property/favorite-button";
import { CashBudget } from "@/components/detail/cash-budget";
import { FactsGrid } from "@/components/detail/facts-grid";
import { Gallery } from "@/components/detail/gallery";
import { LocationAnalysis } from "@/components/detail/location-analysis";
import { MiniMap } from "@/components/detail/mini-map";
import { PriceHistory } from "@/components/detail/price-history";
import { SaveToList } from "@/components/detail/save-to-list";
import { SourcesList } from "@/components/detail/sources-list";
import { typeLabel } from "@/domain/listing";
import { SEARCH_PATH } from "@/domain/filters";
import { brl, m2 } from "@/domain/money";
import { STATUS_LABEL, type ListingStatus } from "@/domain/lifecycle";
import { lists } from "@/server/favorites";
import { getPropertyDetail } from "@/server/queries/property";
import { isAuthenticated, requireAuth } from "@/auth/session";
import { PurchasePanel } from "@/components/detail/purchase-panel";
import { EvChargerPanel } from "@/components/detail/ev-charger-panel";
import { EvaluationPanel } from "@/components/detail/evaluation-panel";
import { PriceWatch } from "@/components/detail/price-watch";
import { RelatedLinks } from "@/components/detail/related-links";
import { GradeBadge } from "@/components/property/badges";
import { PropertyCardView } from "@/components/property/card";
import type { Evaluation } from "@/domain/evaluation";
import { favoriteIds } from "@/server/favorites";
import { similarProperties } from "@/server/queries/property";
import { watchFor } from "@/server/queries/watches";
import { CommutePanel } from "@/components/detail/commute-panel";
import { NearbyPanel } from "@/components/detail/nearby-panel";
import type { PlacesSummary } from "@/domain/places";
import { DecisionPanel } from "@/components/detail/decision-panel";
import type { CommuteSummary } from "@/domain/commute";
import { locatedWorkplaces } from "@/domain/profile";
import { quickCommute } from "@/server/commute/refresh";
import { getProfile } from "@/server/profile";
import { FollowPrice } from "@/components/follow/follow-price";
import { TrackingPanel } from "@/components/tracking/tracking-panel";
import { trackingFor } from "@/server/tracking/queries";

function Section({ id, title, children, aside }: { id: string; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-2xl border bg-card p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const cleanTitle = (t: string | null) => t?.replace(/^\[DEMONSTRAÇÃO\]\s*/, "") ?? null;

export async function generateMetadata({ params }: PageProps<"/imovel/[id]">): Promise<Metadata> {
  if (!(await isAuthenticated())) return { title: "Imóvel" };
  const d = await getPropertyDetail(Number((await params).id));
  return { title: d ? (cleanTitle(d.property.title) ?? "Imóvel") : "Imóvel não encontrado" };
}

export default async function PropertyPage({ params }: PageProps<"/imovel/[id]">) {
  // Each page verifies the session itself (defence in depth: the layout check alone can be skipped by partial renders).
  await requireAuth();
  const id = Number((await params).id);
  const [d, myLists] = await Promise.all([getPropertyDetail(id), lists()]);
  if (!d) notFound();
  const p = d.property;
  const [watch, similar, profile] = await Promise.all([watchFor(p.id), similarProperties(p), getProfile()]);
  const hasProfile = locatedWorkplaces(profile).length > 0;
  const storedCommute = hasProfile ? ((p.commute ?? null) as CommuteSummary | null) : null;
  const commute = storedCommute ?? (hasProfile && p.lat != null && p.lng != null ? quickCommute(profile, { lat: p.lat, lng: p.lng }) : null);
  const evaluation = (p.saleEval ?? null) as Evaluation | null;
  const plan = evaluation?.negotiation ?? null;
  const housingMonthly = p.condoCents != null && p.iptuMonthlyCents != null ? p.condoCents + p.iptuMonthlyCents : null;
  const similarFavs = await favoriteIds(similar.map((s) => s.id));
  const canonical = d.listings.find((l) => l.status !== "indisponivel" && l.salePriceCents != null && l.salePriceCents === p.salePriceCents) ?? d.listings[0];
  const title = cleanTitle(p.title) ?? typeLabel(p.type);
  const photos = [...new Set(d.listings.flatMap((l) => l.photos))];
  const approximate = p.geoPrecision !== "exata";
  const address = p.street && !canonical?.addressHidden ? [p.street, p.number].filter(Boolean).join(", ") : null;
  const descriptions = [...new Set(d.listings.map((l) => l.description).filter((x): x is string => Boolean(x)))];
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-5 lg:px-6">
      <Link href={SEARCH_PATH} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Voltar à busca
      </Link>
      {p.isDemo && (
        <div className="flex gap-3 rounded-xl border border-demo/30 bg-demo/8 p-4 text-sm">
          <FlaskConical className="mt-0.5 size-5 shrink-0 text-demo" />
          <p>
            <b className="text-demo">Dado de demonstração.</b> Este anúncio é fictício, gerado só para mostrar a interface: não está à venda. A análise da localização usa camadas reais para o ponto sorteado.
          </p>
        </div>
      )}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {p.isDemo && <DemoBadge />}
          <EvChargerBadge features={p.features} long className="px-2.5 py-1 text-sm" />
          <ParkingBadge parking={p.parking} />
          <GradeBadge score={p.saleEvalScore} long />
          <RiskBadge level={p.riskLevel} score={p.riskScore} />
          <DropBadge dropBp={p.saleDropBp} />
          <OpportunityBadges data={p.saleOpportunity} max={3} />
          <PrecisionBadge precision={p.geoPrecision} />
          {p.status !== "ativo" && <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white">{STATUS_LABEL[p.status as ListingStatus]}</span>}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <MapPin className="mt-0.5 size-4 shrink-0" />
          {[address ?? "Endereço não divulgado pela fonte (localização aproximada)", p.neighborhood, p.regional && `Regional ${p.regional}`, "Belo Horizonte"].filter(Boolean).join(" · ")}
        </p>
      </header>

      <FollowPrice propertyId={p.id} />

      <TrackingPanel propertyId={p.id} title={title} data={await trackingFor(p.id)} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Gallery photos={photos} title={title} />
            <div id="mapa" className="space-y-2">
              {p.lat != null && p.lng != null ? (
                <>
                  <MiniMap lat={p.lat} lng={p.lng} approximate={approximate} />
                  <p className="text-xs text-muted-foreground">{p.geoPrecision === "rua" ? "Posição aproximada pela rua: a fonte não informa o ponto exato." : approximate ? "Círculo: localização aproximada (centro do bairro ou endereço oculto pela fonte)." : "Posição do endereço informado."}</p>
                </>
              ) : (
                <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Ainda sem localização no mapa: o endereço será localizado na próxima coleta.</p>
              )}
              {(address || p.lat != null) && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address && !approximate ? [address, p.neighborhood, "Belo Horizonte", "MG"].filter(Boolean).join(", ") : `${p.lat},${p.lng}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-xs hover:bg-accent"
                >
                  <MapPin className="size-4 text-primary" />
                  Abrir no Google Maps
                  <ExternalLink className="size-3.5 text-muted-foreground" />
                </a>
              )}
            </div>
          </div>
          <Section id="a-pe" title="O que há a pé e entorno">
            <NearbyPanel summary={(p.placesSummary ?? null) as PlacesSummary | null} origin={p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null} />
          </Section>
          <EvChargerPanel features={p.features} />
          <Section id="avaliacao" title="Avaliação do Radar">
            <EvaluationPanel evaluation={evaluation} />
          </Section>
          <Section id="deslocamento" title="Deslocamento até o trabalho">
            <CommutePanel summary={commute} quick={hasProfile && !storedCommute && commute != null} hasProfile={hasProfile} maxCommuteMin={profile.maxCommuteMin} housingMonthlyCents={housingMonthly} housingLabel="condomínio + IPTU" />
          </Section>
          <Section id="decisao" title="Negociação e decisão">
            <DecisionPanel negotiation={plan} profile={profile} priceCents={p.salePriceCents} />
          </Section>
          {p.salePriceCents != null && (
            <Section id="custos" title="Quanto custa comprar à vista">
              <CashBudget priceCents={p.salePriceCents} />
            </Section>
          )}
          <Section id="ficha" title="Ficha do imóvel">
            <FactsGrid p={p} />
          </Section>
          {descriptions.length > 0 && (
            <Section id="descricao" title="Descrição original">
              <div className="space-y-3">
                {descriptions.map((t, i) => (
                  <p key={i} className="text-sm leading-relaxed whitespace-pre-line text-foreground/90">{t}</p>
                ))}
              </div>
            </Section>
          )}
          <Section id="analise" title="Análise da localização">
            <LocationAnalysis facts={d.facts} analyzedAt={p.analyzedAt} />
          </Section>
          <Section id="historico" title="Histórico de preços">
            <PriceHistory history={d.history} listings={d.listings} dropBp={p.saleDropBp} droppedAt={p.saleDroppedAt} />
          </Section>
          <Section id="fontes" title={`Onde está anunciado (${d.listings.length})`} aside={<span className="text-xs text-muted-foreground">Menor preço: {brl(p.salePriceCents)}</span>}>
            <SourcesList listings={d.listings} />
            {d.listings.length > 1 && <p className="mt-2 text-xs text-muted-foreground">Anúncios agrupados por endereço, área, quartos, preço e texto. Confira os detalhes em cada fonte.</p>}
          </Section>
          {similar.length > 0 && (
            <Section id="parecidos" title="Imóveis parecidos, melhor avaliados primeiro">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {similar.map((s) => <PropertyCardView key={s.id} p={s} favorite={similarFavs.has(s.id)} compact />)}
              </div>
            </Section>
          )}
          {d.duplicates.length > 0 && (
            <Section id="duplicados" title="Possível mesmo imóvel">
              <p className="mb-3 text-sm text-muted-foreground">Anúncios parecidos que não foram agrupados por falta de evidência suficiente. Podem ser o mesmo imóvel ou vizinhos parecidos.</p>
              <ul className="divide-y rounded-xl border">
                {d.duplicates.map((x) => (
                  <li key={x.otherListingId} className="flex items-center justify-between gap-3 p-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <Copy className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{cleanTitle(x.title) ?? "Anúncio"} · {x.sourceName} · {m2(x.areaM2)} · {brl(x.salePriceCents)}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="text-xs text-muted-foreground">semelhança {Math.round(x.score * 100)}%</span>
                      {x.otherPropertyId && <Link href={`/imovel/${x.otherPropertyId}`} className="text-xs font-medium text-primary hover:underline">Abrir</Link>}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
            <PurchasePanel priceCents={p.salePriceCents} priceM2Cents={p.salePriceM2Cents} condoCents={p.condoCents} iptuMonthlyCents={p.iptuMonthlyCents} />
            <div className="mt-4 flex flex-wrap gap-2">
              <FavoriteButton id={p.id} initial={d.favoriteIn.length > 0} size="sm" />
              <SaveToList propertyId={p.id} lists={myLists} inLists={d.favoriteIn} />
              <CompareButton id={p.id} size="sm" />
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">
              Primeira identificação {p.firstSeenAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · Última verificação {p.lastSeenAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
            </p>
          </div>
          {p.forSale && p.status !== "indisponivel" && (
            <PriceWatch propertyId={p.id} currentCents={p.salePriceCents} watch={watch} suggestedCents={plan?.targetCents ?? null} />
          )}
          <RelatedLinks p={p} />
        </aside>
      </div>
    </div>
  );
}
