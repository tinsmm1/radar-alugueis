import { ExternalLink } from "lucide-react";
import { GradeBadge } from "@/components/property/badges";
import { CONDITION_RANK, comparableFixed, EV_LABEL, EV_RANK, fixedMonthly, type CompareItem } from "@/domain/compare";
import { brl, m2, meters } from "@/domain/money";
import type { NearbyPlace } from "@/domain/places";
import { floorLabel } from "@/domain/floor";
import { NOISE_LABEL } from "@/domain/places-extras";
import { CONDITION_LABEL, isLargeArea, STAGE_LABEL } from "@/domain/tracking";
import { formatVisit } from "@/domain/visits";

export type Row = {
  label: string;
  show: (i: CompareItem) => React.ReactNode;
  /** What makes two cells "equal" for the "só diferenças" toggle. */
  key: (i: CompareItem) => string | number | null;
  /** Hidden when no compared home states it. */
  onlyWhenKnown?: boolean;
  /** Number compared for the highlight; omitted rows get none. */
  value?: (i: CompareItem) => number | null;
  best?: "min" | "max";
};

const none = (text = "Não informado") => <span className="text-muted-foreground">{text}</span>;
const sub = (text: React.ReactNode) => <span className="block text-xs text-muted-foreground">{text}</span>;

/** Row whose compared number is also its identity. */
const numeric = (label: string, best: "min" | "max", value: (i: CompareItem) => number | null, show: (v: number, i: CompareItem) => React.ReactNode): Row => ({
  label, best, value, key: value, show: (i) => { const v = value(i); return v == null ? none() : show(v, i); },
});

const place = (label: string, get: (i: CompareItem) => NearbyPlace | null): Row => ({
  label, best: "min", value: (i) => get(i)?.walkM ?? null, key: (i) => { const p = get(i); return p ? `${p.name}:${p.walkM}` : null; },
  show: (i) => {
    const p = get(i);
    if (!p) return none(i.placesKnown ? "Nenhum encontrado por perto" : "Ainda não analisado");
    return <span>{p.name}{sub(<>{meters(p.walkM)} · {Math.round(p.walkMin)} min a pé{(i.approximate || p.method === "estimativa") && " (estimativa)"}</>)}</span>;
  },
});

export const ROWS: Row[] = [
  numeric("Preço", "min", (i) => i.salePriceCents, (v) => <b>{brl(v)}</b>),
  numeric("Preço por m²", "min", (i) => i.salePriceM2Cents, (v) => `${brl(v)}/m²`),
  numeric("Área", "max", (i) => i.areaM2, (v) => <span>{m2(v)}{isLargeArea(v) && sub("Grande")}</span>),
  numeric("Nota de localização", "max", (i) => i.locationScore, (v, i) => <span>{v} de 100{i.approximate && sub("Posição aproximada")}</span>),
  { label: "Bairro e regional", key: (i) => `${i.neighborhood}|${i.regional}`, show: (i) => <span>{i.neighborhood ?? none()}{i.regional && sub(`Regional ${i.regional}`)}</span> },
  place("Academia", (i) => i.gym),
  place("Supermercado", (i) => i.market),
  place("Drogaria", (i) => i.drugstore),
  place("Shopping", (i) => i.mall),
  {
    label: "Entorno", best: "max", value: (i) => i.surroundings?.score ?? null, key: (i) => i.surroundings?.distanceM ?? null,
    show: (i) => (i.surroundings ? <span>{meters(i.surroundings.distanceM)}{sub(`até a vila ou favela que mais pesa${i.surroundings.name ? ` (${i.surroundings.name})` : ""}`)}</span> : none("Ainda não analisado")),
  },
  { label: "Barulho", key: (i) => i.noise?.level ?? null, show: (i) => (i.noise ? <span>{NOISE_LABEL[i.noise.level]}{(i.noise.reason ?? i.noise.road) && sub(i.noise.reason ?? i.noise.road)}</span> : none("Ainda não analisado")) },
  { label: "Andar", key: (i) => i.floor, show: (i) => (i.floor == null ? none() : floorLabel(i.floor)) },
  { label: "Estado do imóvel", best: "max", value: (i) => (i.condition ? CONDITION_RANK[i.condition] : null), key: (i) => i.condition, show: (i) => (i.condition ? CONDITION_LABEL[i.condition] : none("Não avaliei")) },
  { label: "Carregador elétrico", onlyWhenKnown: true, best: "max", value: (i) => (i.ev ? EV_RANK[i.ev] : null), key: (i) => i.ev, show: (i) => (i.ev ? EV_LABEL[i.ev] : none()) },
  numeric("Quartos", "max", (i) => i.bedrooms, (v) => v),
  numeric("Suítes", "max", (i) => i.suites, (v) => v),
  numeric("Banheiros", "max", (i) => i.bathrooms, (v) => v),
  numeric("Vagas", "max", (i) => i.parking, (v) => v),
  numeric("Condomínio", "min", (i) => i.condoCents, (v) => brl(v)),
  numeric("IPTU por mês", "min", (i) => i.iptuMonthlyCents, (v) => brl(v)),
  {
    label: "Custo fixo mensal", best: "min", value: comparableFixed, key: (i) => { const f = fixedMonthly(i); return `${f.cents}:${f.partial}`; },
    show: (i) => { const f = fixedMonthly(i); return f.cents == null ? none() : <span>{brl(f.cents)}{f.partial && sub(i.condoCents == null ? "Parcial: falta o condomínio" : "Parcial: falta o IPTU")}</span>; },
  },
  numeric("Trajeto ao trabalho", "min", (i) => i.commuteMinutes, (v) => `${v} min`),
  { label: "Avaliação do Radar", best: "max", value: (i) => i.grade, key: (i) => i.grade, show: (i) => (i.grade == null ? none("Na próxima coleta") : <GradeBadge score={i.grade} />) },
  { label: "Etapa", key: (i) => i.stage, show: (i) => (i.stage ? STAGE_LABEL[i.stage] : none("Não acompanho")) },
  numeric("Minha nota", "max", (i) => i.rating, (v) => `${v} de 5`),
  {
    label: "Última visita", key: (i) => (i.lastVisit ? `${i.lastVisit.at.getTime()}` : null),
    show: (i) => (i.lastVisit ? <span>{formatVisit(i.lastVisit.at)}{i.lastVisit.rating != null && sub(`Nota ${i.lastVisit.rating} de 5`)}{i.lastVisit.comment && <span className="mt-1 line-clamp-6 block text-xs whitespace-pre-line">{i.lastVisit.comment}</span>}</span> : none("Ainda não visitei")),
  },
  { label: "Anotação", key: (i) => i.note, show: (i) => (i.note ? <span className="line-clamp-6 text-xs whitespace-pre-line">{i.note}</span> : none("Sem anotação")) },
  { label: "Anúncio", key: (i) => i.url, show: (i) => (i.url ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">Abrir anúncio <ExternalLink className="size-3.5" /></a> : none("Sem link")) },
];
