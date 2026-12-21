import { describe, expect, it } from "vitest";
import { inRegion, REGION_BAIRROS, regionBairro } from "./region";

const at = (neighborhood: string | null, lat: number | null = null, lng: number | null = null) => ({ neighborhood, lat, lng });

describe("region of interest", () => {
  it("has the 14 bairros the owner named, each once", () => {
    expect(REGION_BAIRROS.filter((b) => b.relation === "nucleo")).toHaveLength(14);
    expect(new Set(REGION_BAIRROS.map((b) => b.name)).size).toBe(REGION_BAIRROS.length);
  });
  it("recognises spelling variants", () => {
    for (const n of ["Nova Suíça", "NOVA SUISSA", "nova suica"]) expect(regionBairro(n)?.name).toBe("Nova Suíça");
    expect(regionBairro("Sto. Antônio")?.name).toBe("Santo Antônio");
    expect(regionBairro("S. Pedro")?.name).toBe("São Pedro");
    expect(regionBairro("Bairro Gutierres")).toMatchObject({ name: "Gutierrez", regional: "Oeste" });
    expect(regionBairro("Pampulha")).toBeNull();
    expect(regionBairro(null)).toBeNull();
  });
  it("falls back to coordinates only for an unrecognised bairro", () => {
    for (const n of ["Sion", "Luxemburgo", "Grajaú", "Barroca", "Calafate"]) expect(inRegion(at(n))).toBe(true);
    expect(inRegion(at("Vila Sem Cadastro", -19.945, -43.955))).toBe(true);
    expect(inRegion(at(null, -19.975, -43.968))).toBe(true); // Buritis
    expect(inRegion(at("Centro", -19.919, -43.9386))).toBe(false); // Praça Sete
    expect(inRegion(at("São José", -19.858, -43.978))).toBe(false); // Pampulha
    expect(inRegion(at("Outro"))).toBe(false);
  });
  it("a selection narrows it and accepts variants", () => {
    expect(inRegion(at("Nova Suissa"), ["Nova Suíça"])).toBe(true);
    expect(inRegion(at("Sion"), ["Nova Suíça"])).toBe(false);
    expect(inRegion(at(null, -19.975, -43.968), ["Buritis"])).toBe(false);
    expect(inRegion(at("Sion"), [])).toBe(true);
  });
});
