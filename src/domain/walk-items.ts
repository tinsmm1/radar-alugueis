import { distanceText } from "./distance";
import { WALK_LIMIT_M } from "./places";
import { NEAREST_KINDS, type Nearest, type NearestKind } from "./places-extras";
import type { AnalysisItem } from "./risk";

const TITLE: Record<NearestKind, string> = { academia: "Academia", supermercado: "Supermercado", drogaria: "Drogaria" };
/** Straight-line items of the map base that the walking base replaces. */
const REPLACED = new Set(["supermercado", "farmacia"]);

/**
 * The analysis list with gym, supermarket and drugstore from the walking base (names and metres on
 * foot), so it never disagrees with the top of the page. Homes not measured yet keep the map items.
 */
export function withWalkItems(items: AnalysisItem[], nearest: Nearest | null): AnalysisItem[] {
  const walk = NEAREST_KINDS.map((kind): AnalysisItem => {
    const x = nearest?.[kind];
    const far = x ? x.walkM > WALK_LIMIT_M : true;
    return {
      key: `a_pe:${kind}`, group: "servicos", title: TITLE[kind],
      level: !nearest ? "sem_dados" : far ? "neutro" : "positivo",
      description: !nearest ? "Distância a pé ainda não calculada." : x ? `${x.name} a ${x.about ? "cerca de " : ""}${distanceText(x.walkM)} a pé (${x.walkMin} min).` : "Nenhuma opção a até 3 km na base consultada.",
      distanceM: x?.walkM ?? null, category: "infraestrutura", source: "Base de estabelecimentos do Radar, distância a pé", sourceUrl: null, sourceDate: null,
    };
  });
  const rest = nearest ? items.filter((i) => !REPLACED.has(i.key)) : items;
  const added = nearest ? walk : walk.filter((i) => i.key === "a_pe:academia");
  return [...rest.filter((i) => i.group !== "servicos"), ...added, ...rest.filter((i) => i.group === "servicos")];
}
