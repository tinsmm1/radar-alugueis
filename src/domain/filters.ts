import { z } from "zod";
import { WALK_LIMIT_M } from "./places";
import { FEATURE_LABEL, FEATURES, PROPERTY_TYPES, TYPE_LABEL } from "./listing";
import { parseBbox } from "./geo";

export const SORTS = ["relevancia", "melhor_avaliacao", "melhor_localizacao", "academia_perto", "menor_preco", "menor_preco_m2", "maior_area", "recentes", "maior_reducao", "menor_risco", "oportunidade", "menor_deslocamento"] as const;
export type Sort = (typeof SORTS)[number];

export const SORT_LABEL: Record<Sort, string> = {
  relevancia: "Mais relevantes",
  menor_preco: "Menor preço",
  menor_preco_m2: "Menor preço por m²",
  maior_area: "Maior área",
  recentes: "Mais recentes",
  maior_reducao: "Maior redução de preço",
  menor_risco: "Menor índice de risco",
  oportunidade: "Melhores oportunidades",
  melhor_avaliacao: "Melhor avaliação",
  menor_deslocamento: "Mais perto do trabalho",
  melhor_localizacao: "Melhor localização",
  academia_perto: "Academia mais perto a pé",
};

const money = z.int().min(0).max(1_000_000).optional(); // reais
const count = z.int().min(0).max(20).optional();
const list = (max = 60) => z.array(z.string().min(1).max(80)).max(max).default([]);

export const filterSchema = z.object({
  /** Always buying. Old links with modo=aluguel are read as buying too. */
  modo: z.literal("compra").catch("compra").default("compra"),
  q: z.string().trim().max(120).optional(),
  bairros: list(),
  regionais: list(12),
  /** Distance search: centre "lat,lng" and radius in km. */
  perto: z.string().regex(/^-?\d{1,2}\.\d+,-?\d{1,3}\.\d+$/).optional(),
  pertoNome: z.string().max(120).optional(),
  raioKm: z.number().min(0.2).max(30).optional(),
  bbox: z.string().max(80).optional(),
  condoMin: money,
  condoMax: money,
  iptuMin: money,
  iptuMax: money,
  /** Asking price and price per m² (reais). */
  precoMin: z.int().min(0).max(100_000_000).optional(),
  precoMax: z.int().min(0).max(100_000_000).optional(),
  precoM2Max: z.int().min(0).max(1_000_000).optional(),
  areaMin: z.int().min(0).max(5000).optional(),
  areaMax: z.int().min(0).max(5000).optional(),
  quartosMin: count,
  quartosMax: count,
  suitesMin: count,
  banheirosMin: count,
  vagasMin: count,
  tipos: z.array(z.enum(PROPERTY_TYPES)).default([]),
  caracteristicas: z.array(z.enum(FEATURES)).default([]),
  recentesDias: z.union([z.literal(1), z.literal(3), z.literal(7), z.literal(30)]).optional(),
  atualizadosDias: z.union([z.literal(1), z.literal(3), z.literal(7)]).optional(),
  reducao: z.boolean().default(false),
  anunciante: z.enum(["proprietario", "imobiliaria"]).optional(),
  localizacao: z.enum(["confirmada", "aproximada"]).optional(),
  custoCompleto: z.boolean().default(false),
  riscoMax: z.enum(["baixo", "moderado", "atencao"]).optional(),
  /** Minimum grade of the critical evaluation (A ≥ 80, B ≥ 65, C ≥ 50). */
  notaMin: z.enum(["A", "B", "C"]).optional(),
  /** Maximum one-way commute to the owner's workplaces (weighted average, minutes). */
  deslocamentoMax: z.int().min(5).max(180).optional(),
  /** Walking analysis: gym within these metres on foot, minimum label, distance to vilas/favelas, region, noise. */
  academiaMax: z.int().min(100).max(5000).optional(),
  /** Which gyms count: every one, or only chains (big and local). Without a distance, chains count within WALK_LIMIT_M. */
  academiaTipo: z.enum(["todas", "rede"]).optional(),
  localMin: z.enum(["excelente", "boa", "regular"]).optional(),
  vilaMin: z.int().min(50).max(5000).optional(),
  naRegiao: z.boolean().default(false),
  semBarulho: z.boolean().default(false),
  /** 2-bedroom homes without a compensation (src/domain/two-bedrooms.ts) go to the end of the list; nothing is hidden. */
  quartosCompensam: z.boolean().default(false),
  semInundacao: z.boolean().default(false),
  oportunidades: z.boolean().default(false),
  /** EV charging stated in the listing (installed charger or prepared infrastructure). */
  carregador: z.boolean().default(false),
  /** Only listings that do not say how many parking spaces they have (takes the place of `vagasMin`). */
  semVaga: z.boolean().default(false),
  incluirIndisponiveis: z.boolean().default(false),
  favoritos: z.boolean().default(false),
  fontes: z.array(z.string().max(60)).max(20).default([]),
  ordem: z.enum(SORTS).default("relevancia"),
});
export type Filter = z.infer<typeof filterSchema>;
export const EMPTY_FILTER: Filter = filterSchema.parse({});

/**
 * What the owner always wants: R$ 450.000 to 700.000, 2+ bedrooms and 2+ parking spaces, with
 * 2-bedroom homes that nothing makes up for at the end. It applies wherever the URL (or a
 * saved search) says nothing about them; "0" in the URL means the owner removed the criterion.
 */
export const PRESET = { precoMin: 450_000, precoMax: 700_000, quartosMin: 2, vagasMin: 2, areaMin: 70 } as const;
const PRESET_KEYS = Object.keys(PRESET) as Array<keyof typeof PRESET>;
/** On/off criteria of the preset, on unless the URL says 0. */
const PRESET_FLAGS = ["quartosCompensam", "naRegiao"] as const;
/** Starting point of every search and of "Limpar tudo". */
export const PRESET_FILTER: Filter = { ...EMPTY_FILTER, ...PRESET, quartosCompensam: true, naRegiao: true };

const LISTS = ["bairros", "regionais", "tipos", "caracteristicas", "fontes"] as const;
const NUMBERS = [
  "condoMin", "condoMax", "iptuMin", "iptuMax", "areaMin", "areaMax",
  "quartosMin", "quartosMax", "suitesMin", "banheirosMin", "vagasMin", "recentesDias", "atualizadosDias", "raioKm",
  "precoMin", "precoMax", "precoM2Max", "deslocamentoMax", "academiaMax", "vilaMin",
] as const;
const FLAGS = ["naRegiao", "semBarulho", "quartosCompensam", "reducao", "custoCompleto", "semInundacao", "oportunidades", "carregador", "semVaga", "incluirIndisponiveis", "favoritos"] as const;
const STRINGS = ["q", "perto", "pertoNome", "bbox", "anunciante", "localizacao", "riscoMax", "notaMin", "academiaTipo", "localMin", "ordem"] as const;

type Params = { get(name: string): string | null; getAll(name: string): string[] };

/** URL search params → Filter; invalid parts are dropped one by one, never the whole filter. */
export function filterFromParams(params: Params): Filter {
  const raw: Record<string, unknown> = {};
  for (const k of LISTS) {
    const values = params.getAll(k).flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
    // Types that are no longer offered (houses, lofts…) leave old links and saved searches one by one.
    const known = k === "tipos" ? values.filter((v) => (PROPERTY_TYPES as readonly string[]).includes(v)) : values;
    if (known.length) raw[k] = known;
  }
  for (const k of NUMBERS) {
    const v = params.get(k);
    if (v != null && v !== "" && Number.isFinite(Number(v))) raw[k] = Number(v);
  }
  for (const k of FLAGS) if (params.get(k) === "1") raw[k] = true;
  for (const k of STRINGS) {
    const v = params.get(k);
    if (v) raw[k] = v;
  }
  const full = filterSchema.safeParse(raw);
  if (full.success) return withPreset(full.data, params);
  const keep: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const one = filterSchema.safeParse({ [k]: v });
    if (one.success) keep[k] = v;
  }
  return withPreset(filterSchema.parse(keep), params);
}

function withPreset(f: Filter, params: Params): Filter {
  const out = { ...f };
  for (const k of PRESET_KEYS) {
    if (params.get(k) === "0") delete out[k];
    else out[k] ??= PRESET[k];
  }
  for (const k of PRESET_FLAGS) out[k] = params.get(k) !== "0";
  return out;
}

/** Filter → compact URL params (defaults and the preset omitted; a removed preset criterion is written as 0). */
export function filterToParams(f: Filter): URLSearchParams {
  const p = new URLSearchParams();
  for (const k of STRINGS) {
    const v = f[k];
    if (v && !(k === "ordem" && v === "relevancia")) p.set(k, String(v));
  }
  for (const k of LISTS) if (f[k].length) p.set(k, f[k].join(","));
  const preset: Partial<Record<string, number>> = PRESET;
  for (const k of NUMBERS) {
    if (k in preset) {
      if ((f[k] || 0) !== preset[k]) p.set(k, String(f[k] || 0));
    } else if (f[k] != null) p.set(k, String(f[k]));
  }
  for (const k of FLAGS) {
    if ((PRESET_FLAGS as readonly string[]).includes(k)) {
      if (!f[k]) p.set(k, "0");
    } else if (f[k]) p.set(k, "1");
  }
  return p;
}

/** How many criteria are active (badge on the filter button); sort and map area not counted. */
export function activeCount(f: Filter): number {
  let n = 0;
  for (const k of LISTS) if (f[k].length) n++;
  for (const k of NUMBERS) if (f[k] != null && k !== "raioKm") n++;
  for (const k of FLAGS) if (f[k]) n++;
  for (const k of ["q", "perto", "anunciante", "localizacao", "riscoMax", "notaMin", "localMin"] as const) if (f[k]) n++;
  return n;
}

const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR")}`;
const range = (label: string, min?: number, max?: number, fmt = reais) =>
  min != null && max != null ? `${label} ${fmt(min)} a ${fmt(max)}` : min != null ? `${label} ≥ ${fmt(min)}` : max != null ? `${label} ≤ ${fmt(max)}` : null;

/** Human summary for saved searches and emails. */
export function describeFilter(f: Filter): string {
  const parts = [
    f.q && `"${f.q}"`,
    f.bairros.length && (f.bairros.length <= 3 ? f.bairros.join(", ") : `${f.bairros.length} bairros`),
    f.regionais.length && `Regional ${f.regionais.join(", ")}`,
    f.perto && `até ${f.raioKm ?? 2} km de ${f.pertoNome ?? "um ponto"}`,
    f.bbox && parseBbox(f.bbox) && "área do mapa",
    f.tipos.length && f.tipos.map((t) => TYPE_LABEL[t]).join(", "),
    range("condomínio", f.condoMin, f.condoMax),
    range("IPTU/mês", f.iptuMin, f.iptuMax),
    range("preço", f.precoMin, f.precoMax),
    f.precoM2Max != null && `até ${reais(f.precoM2Max)}/m²`,
    range("área", f.areaMin, f.areaMax, (v) => `${v} m²`),
    range("quartos", f.quartosMin, f.quartosMax, String),
    f.suitesMin && `${f.suitesMin}+ suítes`,
    f.banheirosMin && `${f.banheirosMin}+ banheiros`,
    f.semVaga ? "vaga não informada" : f.vagasMin && `${f.vagasMin}+ vagas`,
    f.caracteristicas.length && f.caracteristicas.map((c) => FEATURE_LABEL[c]).join(", "),
    f.recentesDias && `anunciados em ${f.recentesDias} dia(s)`,
    f.atualizadosDias && `atualizados em ${f.atualizadosDias} dia(s)`,
    f.reducao && "com redução de preço",
    f.anunciante && (f.anunciante === "proprietario" ? "direto com proprietário" : "de imobiliárias"),
    f.localizacao && (f.localizacao === "confirmada" ? "endereço confirmado" : "localização aproximada"),
    f.custoCompleto && "custo completo",
    f.riscoMax && `risco até ${f.riscoMax}`,
    f.notaMin && `avaliação ${f.notaMin}${f.notaMin === "A" ? "" : " ou melhor"}`,
    f.deslocamentoMax != null && `até ${f.deslocamentoMax} min do trabalho`,
    f.naRegiao && "na minha região",
    (f.academiaMax != null || f.academiaTipo === "rede") && `academia${f.academiaTipo === "rede" ? " de rede" : ""} a pé até ${(f.academiaMax ?? WALK_LIMIT_M).toLocaleString("pt-BR")} m`,
    f.localMin && `localização ${f.localMin}${f.localMin === "excelente" ? "" : " ou melhor"}`,
    f.vilaMin != null && `a ${f.vilaMin.toLocaleString("pt-BR")} m ou mais de vilas e favelas`,
    f.semBarulho && "sem barulho alto",
    f.quartosCompensam && "2 quartos só se compensar",
    f.semInundacao && "fora de suscetibilidade a inundação",
    f.oportunidades && "oportunidades",
    f.carregador && "carregador de carro elétrico",
    f.favoritos && "favoritos",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Todos os imóveis";
}

/** The search page. The home page (/) sends old links with filters here. */
export const SEARCH_PATH = "/buscar";

/** Link to the search with this filter (partial: the rest is the preset). */
export function searchHref(f: Partial<Filter> = {}): string {
  const q = filterToParams({ ...PRESET_FILTER, ...f }).toString();
  return q ? `${SEARCH_PATH}?${q}` : SEARCH_PATH;
}
