import { describe, expect, it } from "vitest";
import { isCommercial } from "./apify";
import { collectFiltersSchema, DEFAULT_COLLECT_FILTERS, describeFilters, isDefaultFilters, keepListing, readCollectFilters } from "./collect-filters";
import { EMPTY_LISTING, type NormalizedListing } from "./listing";
import { DEFAULT_BAIRROS } from "./region";

const F = DEFAULT_COLLECT_FILTERS;
const listing = (over: Partial<NormalizedListing>): NormalizedListing => ({ ...EMPTY_LISTING, externalId: "1", type: "apartamento", salePriceCents: 60_000_000, neighborhood: "Buritis", areaM2: 80, bedrooms: 3, ...over });

describe("collect filters", () => {
  it("defaults to the owner's purchase limits in the region of interest", () => {
    expect(F).toMatchObject({ vendaMin: 450_000, vendaMax: 700_000, areaMin: 70, quartosMin: 2, vagasMin: 2 });
    expect(F.bairros).toEqual(DEFAULT_BAIRROS);
    expect(isDefaultFilters(F)).toBe(true);
    expect(describeFilters(F)).toMatch(/R\$ 450\.000 a R\$ 700\.000 · 70 m² ou mais · 2 quartos ou mais · 2 vagas ou mais/);
  });

  it("filters stored by the rent-and-buy version become the new defaults; current ones are kept", () => {
    expect(readCollectFilters(null)).toEqual(F);
    expect(readCollectFilters({ tipos: ["apartamento", "casa"], aluguelMax: 3000, vendaMax: 900_000, quartosMin: 1, regionais: ["Pampulha"] })).toEqual(F);
    expect(readCollectFilters({ v: 2, vendaMax: "muito" })).toEqual(F);
    const mine = collectFiltersSchema.parse({ vendaMax: 600_000, areaMin: 90, bairros: ["buritis", "SION", "Venda Nova"] });
    expect(mine.bairros).toEqual(["Buritis", "Sion"]);
    expect(readCollectFilters(JSON.parse(JSON.stringify(mine)))).toEqual(mine);
    expect(isDefaultFilters(mine)).toBe(false);
    expect(collectFiltersSchema.safeParse({ bairros: ["Venda Nova"] }).success).toBe(false);
  });

  it("checks price, area, bedrooms and bairro on import", () => {
    expect(keepListing(listing({}), F)).toBe(true);
    expect(keepListing(listing({ salePriceCents: 70_000_000 }), F)).toBe(true);
    expect(keepListing(listing({ salePriceCents: 70_000_100 }), F)).toBe(false);
    expect(keepListing(listing({ salePriceCents: 44_999_900 }), F)).toBe(false);
    expect(keepListing(listing({ areaM2: 69 }), F)).toBe(false);
    expect(keepListing(listing({ bedrooms: 1 }), F)).toBe(false);
    expect(keepListing(listing({ areaM2: null, bedrooms: null }), F)).toBe(true);
    expect([0, 1, 2, null].map((parking) => keepListing(listing({ parking }), F))).toEqual([false, false, true, true]);
    expect(keepListing(listing({ purposes: ["aluguel"], salePriceCents: null, rentCents: 300_000 }), F)).toBe(false);
    expect(keepListing(listing({ neighborhood: "Castelo" }), F)).toBe(false);
    expect(keepListing(listing({ neighborhood: "BAIRRO NOVA SUICA" }), F)).toBe(true);
    expect(keepListing(listing({ neighborhood: "Sion" }), { ...F, bairros: ["Buritis"] })).toBe(false);
  });

  it("a listing without a bairro stays only when its coordinates are in the region", () => {
    expect(keepListing(listing({ neighborhood: null }), F)).toBe(false);
    expect(keepListing(listing({ neighborhood: null, lat: -19.9379, lng: -43.9345 }), F)).toBe(true); // Savassi
    expect(keepListing(listing({ neighborhood: null, lat: -19.9379, lng: -43.9345 }), { ...F, bairros: ["Buritis"] })).toBe(false);
    expect(keepListing(listing({ neighborhood: null, lat: -19.8157, lng: -43.9542 }), F)).toBe(false); // Venda Nova
  });

  it("recognises commercial property", () => {
    expect(isCommercial("COMMERCIAL", "APARTMENT", null)).toBe(true);
    expect(isCommercial(null, "COMMERCIAL_PROPERTY", null)).toBe(true);
    expect(isCommercial(null, "OFFICE", null)).toBe(true);
    expect(isCommercial(null, null, "Sala comercial com 30 m² no Centro")).toBe(true);
    expect(isCommercial("RESIDENTIAL", "APARTMENT", "Apartamento perto de loja")).toBe(false);
  });
});
