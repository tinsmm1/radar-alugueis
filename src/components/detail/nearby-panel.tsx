import { Dumbbell, ExternalLink, Info, MapPinned, Pill as PillIcon, ShoppingBag, ShoppingCart, Volume2, type LucideIcon } from "lucide-react";
import { BusRow } from "@/components/detail/bus-row";
import { LocationBadge } from "@/components/property/location-badge";
import { distanceText } from "@/domain/distance";
import { GYM_NOTE, GYM_TIER, gymTier } from "@/domain/gyms";
import { SURROUNDINGS_NOTE, surroundingsText } from "@/domain/location-score";
import { NOISE_LABEL, NOISE_NOTE } from "@/domain/noise";
import { PLACE_KIND_LABEL, PLACE_KINDS, WALK_LIMIT_M, type NearbyPlace, type PlaceKind, type PlacesSummary } from "@/domain/places";
import { cn } from "@/lib/utils";

type Origin = { lat: number; lng: number };
const ICON: Record<PlaceKind, LucideIcon> = { academia: Dumbbell, supermercado: ShoppingCart, drogaria: PillIcon, shopping: ShoppingBag };

const directions = (o: Origin, p: NearbyPlace) => `https://www.google.com/maps/dir/?api=1&origin=${o.lat},${o.lng}&destination=${p.lat},${p.lng}&travelmode=walking`;

function PlaceRow({ place: p, kind, origin }: { place: NearbyPlace; kind: PlaceKind; origin: Origin }) {
  const notes = [kind === "academia" && GYM_TIER[gymTier(p)].label, p.estimated && "posição estimada"].filter(Boolean).join(", ");
  return (
    <li className="flex items-baseline justify-between gap-2 text-sm">
      <span className="min-w-0">
        <a href={directions(origin, p)} target="_blank" rel="noopener noreferrer" className="hover:underline" title={p.address ?? undefined}>
          {p.name}
          <ExternalLink className="ml-1 inline size-3 text-muted-foreground" aria-label="Rota a pé no Google Maps" />
        </a>
        {notes && <span className="ml-1 text-[11px] text-muted-foreground">{notes}</span>}
      </span>
      <span className={cn("shrink-0 text-xs tabular-nums", p.walkM <= WALK_LIMIT_M ? "font-semibold text-emerald-700" : "text-muted-foreground")}>
        {p.method === "estimativa" && "cerca de "}
        {distanceText(p.walkM)}, {p.walkMin} min
      </span>
    </li>
  );
}

function Fact({ icon: Icon, title, children, note }: { icon: LucideIcon; title: string; children: React.ReactNode; note: string }) {
  return (
    <div className="flex gap-2.5 rounded-xl border p-3 text-sm">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <div>
        <p><b className="font-medium">{title}:</b> {children}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
      </div>
    </div>
  );
}

/** What is reachable on foot from one point, its entorno and the noise estimate, with honest limits. */
export function NearbyPanel({ summary, origin }: { summary: PlacesSummary | null; origin: Origin | null }) {
  if (!origin) return <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Este imóvel ainda não tem posição no mapa. A análise a pé é feita depois que o endereço for localizado.</p>;
  if (!summary) return <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">A análise a pé deste imóvel será feita na próxima coleta.</p>;
  const gym = summary.nearby.academia[0];
  const all = PLACE_KINDS.flatMap((k) => summary.nearby[k]);
  const headline = gym
    ? `Academia a ${summary.approximate || gym.method === "estimativa" ? "cerca de " : ""}${distanceText(gym.walkM)}, ${gym.walkMin} min a pé`
    : all.length ? "Nenhuma academia cadastrada a até 3 km" : "Sem locais cadastrados nesta área";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <LocationBadge label={summary.label} score={summary.score} gymWalkM={null} className="px-2.5 py-1 text-sm" />
        <p className="text-sm font-medium">{headline}</p>
        {summary.score != null && <span className="text-xs text-muted-foreground">{summary.score}/100</span>}
      </div>
      {summary.approximate && (
        <p className="flex gap-2 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">
          <Info className="mt-0.5 size-4 shrink-0" />A fonte não informa o endereço exato. As distâncias partem do centro do bairro ou de um ponto aproximado: servem só como ideia e não entram na nota.
        </p>
      )}
      {(summary.byStreet || summary.routesPending) && (
        <p className="flex gap-2 rounded-lg bg-muted/50 p-2.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />{[summary.byStreet && "Posição aproximada pela rua: as distâncias podem variar cerca de 70 m.", summary.routesPending && "Parte das distâncias ainda é estimativa; as rotas reais entram assim que o serviço responder."].filter(Boolean).join(" ")}
        </p>
      )}
      {all.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {PLACE_KINDS.map((k) => {
            const Icon = ICON[k];
            return (
              <div key={k}>
                <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Icon className="size-4 text-primary" aria-hidden />{PLACE_KIND_LABEL[k]}</h3>
                {summary.nearby[k].length ? <ul className="space-y-1">{summary.nearby[k].map((p) => <PlaceRow key={p.id} place={p} kind={k} origin={origin} />)}</ul> : <p className="text-xs text-muted-foreground">Nenhum cadastrado por perto.</p>}
                {k === "academia" && <p className="mt-1.5 text-xs text-muted-foreground">{GYM_NOTE}</p>}
              </div>
            );
          })}
        </div>
      )}
      {!summary.approximate && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Fact icon={MapPinned} title="Entorno" note={SURROUNDINGS_NOTE}>{summary.surroundings ? surroundingsText(summary.surroundings) : "sem dados de contornos; conta como neutro"}</Fact>
          <Fact icon={Volume2} title={summary.noise ? NOISE_LABEL[summary.noise.level] : "Barulho"} note={NOISE_NOTE}>{summary.noise ? summary.noise.reason : "sem dados de vias; conta como neutro"}</Fact>
          <BusRow near={summary.bus ?? null} className="rounded-xl" />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Em verde, até {WALK_LIMIT_M} m a pé. {all.some((p) => p.method === "estimativa") && "“Cerca de” é estimativa: linha reta mais 30%. "}Rotas: OpenStreetMap (ODbL), servidor FOSSGIS. Clique no nome para ver o caminho.
      </p>
    </div>
  );
}
