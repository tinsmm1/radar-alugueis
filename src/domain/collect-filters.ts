import { z } from "zod";
import type { NormalizedListing } from "./listing";
import { DEFAULT_BAIRROS, inRegion, regionBairro } from "./region";

/** Version of the stored JSON. Older ones (rent, houses, regionais) are replaced by the defaults below. */
export const FILTERS_VERSION = 2;

const reais = z.int().min(0).max(100_000_000).nullable();

/**
 * Filters of the automatic collection, applied by the robot itself where it can (saves credit) and
 * checked again on import. Prices in whole reais. The types are not a choice: only apartments,
 * penthouses and garden apartments are ever collected.
 */
export const collectFiltersSchema = z.object({
  v: z.literal(FILTERS_VERSION).default(FILTERS_VERSION),
  vendaMin: reais.default(450_000),
  vendaMax: reais.default(700_000),
  areaMin: z.int().min(0).max(1000).nullable().default(70),
  quartosMin: z.int().min(1).max(10).nullable().default(2),
  /** Parking spaces: a listing that states fewer is dropped; one that states none is kept to be checked. */
  vagasMin: z.int().min(1).max(10).nullable().default(2),
  /** Bairro names of the region of interest; anything outside them is dropped. */
  bairros: z
    .array(z.string().max(80))
    .default([...DEFAULT_BAIRROS])
    .transform((names) => [...new Set(names.map((n) => regionBairro(n)?.name).filter((n): n is string => Boolean(n)))])
    .refine((names) => names.length > 0, "Escolha pelo menos um bairro."),
});
export type CollectFilters = z.infer<typeof collectFiltersSchema>;

export const DEFAULT_COLLECT_FILTERS: CollectFilters = collectFiltersSchema.parse({});

/**
 * Stored JSON → filters. JSON of the rent-and-buy version (no `v`) or anything invalid gives the
 * defaults, so the owner's purchase limits are active without a visit to the admin.
 */
export function readCollectFilters(raw: unknown): CollectFilters {
  if (!raw || typeof raw !== "object" || (raw as { v?: unknown }).v !== FILTERS_VERSION) return DEFAULT_COLLECT_FILTERS;
  const res = collectFiltersSchema.safeParse(raw);
  return res.success ? res.data : DEFAULT_COLLECT_FILTERS;
}

const defaultBairros = (f: CollectFilters) => f.bairros.length === DEFAULT_BAIRROS.length && DEFAULT_BAIRROS.every((b) => f.bairros.includes(b));

export function isDefaultFilters(f: CollectFilters): boolean {
  const d = DEFAULT_COLLECT_FILTERS;
  return f.vendaMin === d.vendaMin && f.vendaMax === d.vendaMax && f.areaMin === d.areaMin && f.quartosMin === d.quartosMin && f.vagasMin === d.vagasMin && defaultBairros(f);
}

/**
 * Import-time check of the same filters. Unknown area, bedrooms or parking never exclude a listing; a listing
 * without a recognised bairro stays only when its coordinates are inside a chosen one.
 */
export function keepListing(l: NormalizedListing, f: CollectFilters): boolean {
  if (!l.purposes.includes("compra") || l.salePriceCents == null) return false;
  if (f.vendaMin && l.salePriceCents < f.vendaMin * 100) return false;
  if (f.vendaMax && l.salePriceCents > f.vendaMax * 100) return false;
  if (f.areaMin && l.areaM2 != null && l.areaM2 < f.areaMin) return false;
  if (f.quartosMin && l.bedrooms != null && l.bedrooms < f.quartosMin) return false;
  if (f.vagasMin && l.parking != null && l.parking < f.vagasMin) return false;
  const bairro = regionBairro(l.neighborhood);
  return bairro ? f.bairros.includes(bairro.name) : inRegion(l, f.bairros);
}

/** Why a listing stays out, in one or two words (admin report). */
export function dropReason(l: NormalizedListing, f: CollectFilters): string | null {
  if (keepListing(l, f)) return null;
  if (!l.purposes.includes("compra") || l.salePriceCents == null) return "sem preço de venda";
  if ((f.vendaMin && l.salePriceCents < f.vendaMin * 100) || (f.vendaMax && l.salePriceCents > f.vendaMax * 100)) return "preço";
  if (f.areaMin && l.areaM2 != null && l.areaM2 < f.areaMin) return "área";
  if (f.quartosMin && l.bedrooms != null && l.bedrooms < f.quartosMin) return "quartos";
  if (f.vagasMin && l.parking != null && l.parking < f.vagasMin) return "vagas";
  return `bairro ${l.neighborhood ?? "não informado"}${l.city && !/belo horizonte/i.test(l.city) ? ` (${l.city})` : ""}`;
}

/** Short pt-BR summary for the admin page. */
export function describeFilters(f: CollectFilters): string {
  const brl = (v: number) => `R$ ${v.toLocaleString("pt-BR")}`;
  const price = f.vendaMin && f.vendaMax ? `${brl(f.vendaMin)} a ${brl(f.vendaMax)}` : f.vendaMin ? `a partir de ${brl(f.vendaMin)}` : f.vendaMax ? `até ${brl(f.vendaMax)}` : "qualquer preço";
  return [
    "Apartamentos, coberturas e áreas privativas à venda",
    price,
    f.areaMin && `${f.areaMin} m² ou mais`,
    f.quartosMin && `${f.quartosMin} quartos ou mais`,
    f.vagasMin && `${f.vagasMin} ${f.vagasMin === 1 ? "vaga" : "vagas"} ou mais`,
    defaultBairros(f) ? `os ${DEFAULT_BAIRROS.length} bairros da região de interesse` : f.bairros.length <= 4 ? f.bairros.join(", ") : `${f.bairros.length} bairros`,
  ]
    .filter(Boolean)
    .join(" · ");
}
