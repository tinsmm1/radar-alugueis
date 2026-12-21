import { normalizeText } from "./text";

/**
 * The owner's region of interest: the ring formed by the 14 named bairros ("nucleo") plus the
 * ones enclosed by it ("dentro") and touching it ("vizinho"). All of them count equally. Names are compared normalised
 * (no accents, "Sto"/"Sta"/"S." expanded, known spelling variants).
 */
export type RegionBairro = { name: string; regional: "Oeste" | "Centro-Sul"; relation: "nucleo" | "dentro" | "vizinho"; variants?: string[] };

const O = "Oeste" as const;
const CS = "Centro-Sul" as const;
export const REGION_BAIRROS: readonly RegionBairro[] = [
  { name: "Lourdes", regional: CS, relation: "nucleo" },
  { name: "Cidade Jardim", regional: CS, relation: "nucleo" },
  { name: "Prado", regional: O, relation: "nucleo" },
  { name: "Gutierrez", regional: O, relation: "nucleo", variants: ["Gutierres", "Guitierrez", "Gutierez"] },
  { name: "Nova Suíça", regional: O, relation: "nucleo", variants: ["Nova Suissa"] },
  { name: "Salgado Filho", regional: O, relation: "nucleo" },
  { name: "Estoril", regional: O, relation: "nucleo" },
  { name: "Buritis", regional: O, relation: "nucleo", variants: ["Buriti"] },
  { name: "Santa Lúcia", regional: CS, relation: "nucleo" },
  { name: "Sion", regional: CS, relation: "nucleo" },
  { name: "Santo Antônio", regional: CS, relation: "nucleo" },
  { name: "São Pedro", regional: CS, relation: "nucleo" },
  { name: "Cruzeiro", regional: CS, relation: "nucleo" },
  { name: "Savassi", regional: CS, relation: "nucleo" },
  { name: "Luxemburgo", regional: CS, relation: "dentro" },
  { name: "Coração de Jesus", regional: CS, relation: "dentro" },
  { name: "Vila Paris", regional: CS, relation: "dentro" },
  { name: "São Bento", regional: CS, relation: "dentro" },
  { name: "Santo Agostinho", regional: CS, relation: "dentro" },
  { name: "Funcionários", regional: CS, relation: "dentro" },
  { name: "Carmo", regional: CS, relation: "dentro", variants: ["Carmo Sion"] },
  { name: "Anchieta", regional: CS, relation: "dentro" },
  { name: "Alto Barroca", regional: O, relation: "dentro" },
  { name: "Barroca", regional: O, relation: "dentro" },
  { name: "Grajaú", regional: O, relation: "dentro" },
  { name: "Jardim América", regional: O, relation: "dentro" },
  { name: "Nova Granada", regional: O, relation: "dentro" },
  { name: "Calafate", regional: O, relation: "vizinho" },
  { name: "Havaí", regional: O, relation: "vizinho", variants: ["Hawaí"] },
  { name: "Estrela Dalva", regional: O, relation: "vizinho", variants: ["Estrela D'Alva"] },
  { name: "Palmeiras", regional: O, relation: "vizinho" },
  { name: "Conjunto Santa Maria", regional: CS, relation: "dentro" },
  { name: "Marajó", regional: O, relation: "vizinho" },
  { name: "Betânia", regional: O, relation: "vizinho" },
  { name: "Gameleira", regional: O, relation: "vizinho" },
  { name: "Mangabeiras", regional: CS, relation: "vizinho" },
  { name: "Barro Preto", regional: CS, relation: "vizinho" },
  { name: "Serra", regional: CS, relation: "vizinho" },
  { name: "Belvedere", regional: CS, relation: "vizinho" },
];

/** Comparison key of a bairro name: normalised, without "bairro", with saint titles expanded. */
export function bairroKey(name: string | null | undefined): string {
  return normalizeText(name)
    .replace(/^bairro /, "")
    .replace(/^sto /, "santo ")
    .replace(/^sta /, "santa ")
    .replace(/^s /, "sao ")
    .replace(/ (bh|belo horizonte)$/, "");
}

const BY_KEY = new Map(REGION_BAIRROS.flatMap((b) => [b.name, ...(b.variants ?? [])].map((n) => [bairroKey(n), b] as const)));

/** The region's bairro for a listing's spelling, or null when it is not one of them. */
export const regionBairro = (name: string | null | undefined): RegionBairro | null => BY_KEY.get(bairroKey(name)) ?? null;

/** Approximate outline of the ring, [lat, lng]; used only when the bairro name is not recognised. */
const OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [-19.918, -43.953], [-19.925, -43.925], [-19.936, -43.916], [-19.95, -43.916], [-19.958, -43.924], [-19.964, -43.931],
  [-19.972, -43.933], [-19.981, -43.944], [-19.972, -43.953], [-19.99, -43.968], [-19.988, -43.985], [-19.981, -43.994],
  [-19.968, -43.99], [-19.955, -43.985], [-19.945, -43.985], [-19.927, -43.976], [-19.918, -43.963],
];

function insideOutline(lat: number, lng: number): boolean {
  let inside = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [yi, xi] = OUTLINE[i];
    const [yj, xj] = OUTLINE[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Whether a listing is in the region. The bairro name decides when it is recognised; otherwise
 * coordinates inside the outline do. With `selected` (bairro names) only those count, and a
 * listing without a matching bairro is out, because the outline cannot tell which one it is.
 */
export function inRegion(p: { neighborhood: string | null; lat: number | null; lng: number | null }, selected?: readonly string[]): boolean {
  const bairro = regionBairro(p.neighborhood);
  if (selected?.length) {
    const key = bairroKey(bairro?.name ?? p.neighborhood);
    return key !== "" && selected.some((s) => bairroKey(regionBairro(s)?.name ?? s) === key);
  }
  if (bairro) return true;
  return p.lat != null && p.lng != null && insideOutline(p.lat, p.lng);
}
