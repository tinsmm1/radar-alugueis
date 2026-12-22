import Link from "next/link";
import { Bath, BedDouble, Briefcase, Car, Clock, Ruler } from "lucide-react";
import { FEATURE_LABEL, typeLabel, type Feature } from "@/domain/listing";
import { brl, m2 } from "@/domain/money";
import { STATUS_LABEL, type ListingStatus } from "@/domain/lifecycle";
import type { PropertyCard } from "@/server/search";
import { cn } from "@/lib/utils";
import { EvChargerBadge, GradeBadge, DemoBadge, DropBadge, OpportunityBadges, ParkingBadge, PrecisionBadge, RiskBadge, SourceBadges } from "./badges";
import { CardPhotos } from "./card-photos";
import { CompareButton } from "./compare-button";
import { nearestOf } from "@/domain/places-extras";
import { LocationBadge } from "./location-badge";
import { AddressLine, NearestPlaces } from "./nearest-places";
import { FavoriteButton } from "./favorite-button";

export function relativeTime(d: Date | string | null): string {
  if (!d) return "sem data";
  const ms = Date.now() - new Date(d).getTime();
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return "há menos de 1 h";
  if (h < 24) return `há ${h} h`;
  const days = Math.floor(h / 24);
  return days === 1 ? "ontem" : `há ${days} dias`;
}

export { Photo } from "./photo";

/**
 * Property card: photo, asking price, condo, IPTU, title, neighbourhood, area,
 * rooms, features, sources and last check. Pure markup (works in server and client trees);
 * list/map selection behaviour is added by the caller around it.
 */
export function PropertyCardView({ p, favorite, selected, compact }: { p: PropertyCard; favorite: boolean; selected?: boolean; compact?: boolean }) {
  const title = p.title?.replace(/^\[DEMONSTRAÇÃO\]\s*/, "") || typeLabel(p.type);
  const unavailable = p.status !== "ativo";
  return (
    <article className={cn("group relative overflow-hidden rounded-xl border bg-card shadow-xs transition-all hover:-translate-y-px hover:shadow-md", selected && "border-primary ring-2 ring-primary/30", unavailable && "opacity-75")}>
      <Link href={`/imovel/${p.id}`} className="absolute inset-0 z-10" aria-label={`${title}, ${p.neighborhood ?? ""}`} />
      <div className={cn("relative", compact ? "aspect-[16/9]" : "aspect-[16/10]")}>
        <CardPhotos photos={p.photos} fallback={p.photo} alt={title} className="size-full" />
        <div className="absolute top-2 right-20 left-2 flex flex-wrap gap-1">
          {p.isDemo && <DemoBadge className="bg-white/95" />}
          <DropBadge dropBp={p.saleDropBp} className="bg-white/95" />
          {unavailable && <span className="rounded-full bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-white">{STATUS_LABEL[p.status as ListingStatus]}</span>}
        </div>
        <div className="absolute top-2 right-2 z-20 flex gap-1.5">
          <FavoriteButton id={p.id} initial={favorite} className="bg-white/95 shadow-sm" />
          <CompareButton id={p.id} className="shadow-sm" />
        </div>
      </div>
      <div className="space-y-2.5 p-3.5">
        <div className="space-y-1.5">
          <AddressLine street={!p.addressHidden && p.street} number={p.number} neighborhood={p.neighborhood} />
          <NearestPlaces nearest={nearestOf(p.places)} />
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-lg leading-tight font-semibold tracking-tight">{p.forSale ? brl(p.salePriceCents) : "Não está à venda"}</p>
            {p.salePriceM2Cents != null && <span className="text-xs text-muted-foreground">{brl(p.salePriceM2Cents)}/m²</span>}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Cond. {p.condoCents == null ? "não inf." : brl(p.condoCents)} · IPTU {p.iptuMonthlyCents == null ? "não inf." : `${brl(p.iptuMonthlyCents)}/mês`}
          </p>
        </div>
        <div>
          <h3 className="line-clamp-1 text-sm font-medium">{title}</h3>
          <p className="line-clamp-1 text-xs text-muted-foreground">{p.regional ? `Regional ${p.regional}` : "Regional não informada"}</p>
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-foreground/80">
          <li className="inline-flex items-center gap-1"><Ruler className="size-3.5 text-muted-foreground" />{m2(p.areaM2)}</li>
          <li className="inline-flex items-center gap-1"><BedDouble className="size-3.5 text-muted-foreground" />{p.bedrooms ?? "n/d"} qto{p.suites ? ` (${p.suites} suíte)` : ""}</li>
          <li className="inline-flex items-center gap-1"><Bath className="size-3.5 text-muted-foreground" />{p.bathrooms ?? "n/d"}</li>
          <li className="inline-flex items-center gap-1"><Car className="size-3.5 text-muted-foreground" />{p.parking ?? "n/d"}</li>
          {p.commuteMinutes != null && <li className="inline-flex items-center gap-1" title="Média até o trabalho, só ida, nos seus horários"><Briefcase className="size-3.5 text-muted-foreground" />{p.commuteMinutes} min</li>}
        </ul>
        {!compact && p.features.length > 0 && (
          <p className="line-clamp-1 text-xs text-muted-foreground">{p.features.slice(0, 4).map((f) => FEATURE_LABEL[f as Feature] ?? f).join(" · ")}{p.features.length > 4 ? ` +${p.features.length - 4}` : ""}</p>
        )}
        <div className="flex flex-wrap items-center gap-1">
          <EvChargerBadge features={p.features} />
          <ParkingBadge parking={p.parking} />
          <GradeBadge score={p.saleEvalScore} />
          <LocationBadge label={p.locationLabel} score={p.locationScore} />
          <RiskBadge level={p.riskLevel} score={p.riskScore} />
          <OpportunityBadges data={p.saleOpportunity} max={compact ? 1 : 2} />
          <PrecisionBadge precision={p.geoPrecision} />
        </div>
        <div className="flex items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
          <span className="flex min-w-0 flex-wrap gap-1"><SourceBadges keys={p.sourceKeys} />{(p.listingCount ?? 0) > 1 && <span>{p.listingCount} anúncios</span>}</span>
          <span className="inline-flex shrink-0 items-center gap-1"><Clock className="size-3" />{relativeTime(p.lastSeenAt)}</span>
        </div>
      </div>
    </article>
  );
}
