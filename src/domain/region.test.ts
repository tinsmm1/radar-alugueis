import { describe, expect, it } from "vitest";
import { areaAt, DEFAULT_BAIRROS, inRegion, REGION_BAIRROS, regionBairro } from "./region";

const at = (neighborhood: string | null, lat: number | null = null, lng: number | null = null) => ({ neighborhood, lat, lng });

describe("region of interest", () => {
  it("has the 14 named bairros, the small ones around them, and each name once", () => {
    expect(REGION_BAIRROS.filter((b) => b.class === "citado")).toHaveLength(14);
    expect(new Set(REGION_BAIRROS.map((b) => b.name)).size).toBe(REGION_BAIRROS.length);
    expect(DEFAULT_BAIRROS).toEqual(expect.arrayContaining(["Luxemburgo", "Grajaú", "Cinquentenário", "Parque São José", "Comiteco", "Boa Viagem"]));
    expect(DEFAULT_BAIRROS).not.toContain("Conjunto Santa Maria");
    expect(REGION_BAIRROS.map((b) => b.name)).toContain("Conjunto Santa Maria");
  });
  it("recognises spelling variants and the portal's names", () => {
    for (const n of ["Nova Suíça", "NOVA SUISSA", "Nova Suíssa"]) expect(regionBairro(n)).toMatchObject({ name: "Nova Suíça", zapSlug: "nv-suissa" });
    for (const [n, name] of [["Sto. Antônio", "Santo Antônio"], ["S. Pedro", "São Pedro"], ["Bairro Gutierres", "Gutierrez"], ["Jd. América", "Jardim América"], ["Pq. São José", "Parque São José"]]) expect(regionBairro(n)?.name).toBe(name);
    expect(regionBairro("Pampulha")).toBeNull();
    expect(regionBairro(null)).toBeNull();
  });
  it("a listed bairro decides by name; optional ones are out unless chosen", () => {
    for (const n of ["Sion", "Luxemburgo", "Grajaú", "Barroca", "Calafate"]) expect(inRegion(at(n))).toBe(true);
    expect(inRegion(at("Centro"))).toBe(false);
    expect(inRegion(at("Centro"), ["Centro"])).toBe(true);
    expect(inRegion(at("Sion"), ["Nova Suíça"])).toBe(false);
    expect(inRegion(at("Sion"), [])).toBe(true);
  });
  it("Ventosa counts by its coordinates: inside Estoril yes, inside the vila or without position no", () => {
    expect(inRegion(at("Ventosa", -19.96307, -43.96115))).toBe(true);
    expect(inRegion(at("Ventosa", -19.95187, -43.97266))).toBe(false);
    expect(inRegion(at("Ventosa"))).toBe(false);
    expect(inRegion(at("Ventosa", -19.96307, -43.96115), ["Sion"])).toBe(false);
  });
  it("an unknown name falls back to the coordinates", () => {
    expect(inRegion(at(null, -19.97588, -43.96913))).toBe(true); // Buritis
    expect(inRegion(at("Centro Histórico", -19.919, -43.9386))).toBe(false); // Praça Sete
    expect(areaAt(-19.858, -43.978)).toBeNull(); // Pampulha
    expect(inRegion(at("Outro"))).toBe(false);
  });
});
