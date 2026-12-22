import { describe, expect, it } from "vitest";
import { classifyType, normalizeType, typeLabel } from "./property-type";

const verdict = (title: string | null, unit?: string) => {
  const v = classifyType({ title, unit });
  return v.ok ? v.type : v.reason;
};

describe("allowed types", () => {
  it.each([
    ["Apartamento com casa de máquinas reformada", undefined, "apartamento"],
    ["Apto 2 qts no Sion", undefined, "apartamento"],
    ["Apartamento 3 quartos perto do Flat Savassi", undefined, "apartamento"],
    ["Apartamento duplex 3 quartos", undefined, "apartamento"],
    ["Duplex no Buritis", undefined, "apartamento"],
    ["Cobertura duplex", undefined, "cobertura"],
    ["Apartamento tipo cobertura, 4 quartos", "APARTMENT", "cobertura"],
    ["Apartamento com área privativa no Prado", "APARTMENT", "area_privativa"],
    ["Apartamento com 90 m² de área privativa", "APARTMENT", "apartamento"],
    ["Apartamento, área privativa de 90 m²", "APARTMENT", "apartamento"],
    ["Residencial Casa Nova, apartamento 3 quartos", "APARTMENT", "apartamento"],
    ["3 quartos no Gutierrez", "APARTMENT", "apartamento"],
    ["4 quartos no Gutierrez", "PENTHOUSE", "cobertura"],
    ["3 quartos no Gutierrez", undefined, null],
  ])("%s (%s) is %s", (title, unit, expected) => expect(verdict(title, unit)).toBe(expected));

  it.each([
    ["Casa de vila no Prado", undefined, /casa/],
    ["Vaga de garagem à venda no Sion", undefined, /comercial/],
    ["Casa com cobertura e 4 quartos", undefined, /casa/],
    ["Casa em condomínio fechado", "CONDOMINIUM", /casa/],
    ["4 quartos no Estoril", "HOME", /casa/],
    ["3 quartos", "Residential / Village House", /casa/],
    ["Studio mobiliado", "APARTMENT", /studio/],
    ["Apartamento tipo studio 35 m²", "APARTMENT", /studio/],
    ["Flat no Lourdes", undefined, /flat/],
    ["1 quarto", "KITNET", /kitnet/],
    ["Loft moderno", undefined, /loft/],
    ["Excelente oportunidade", "COMMERCIAL_PROPERTY", /comercial/],
    ["Oportunidade", "ALLOTMENT_LAND", /terreno/],
    ["Lote à venda em Buritis", undefined, /terreno/],
    ["Sala comercial à venda no Prado", undefined, /comercial/],
  ])("%s (%s) is refused", (title, unit, reason) => expect(verdict(title, unit)).toMatch(reason));

  it("normalizeType only returns allowed types; old types keep a label", () => {
    expect(normalizeType("Cobertura")).toBe("cobertura");
    expect(normalizeType("casa", "Linda")).toBeNull();
    expect(normalizeType("Galpão")).toBeNull();
    expect(normalizeType("Apartamento perto de loja e escritório")).toBe("apartamento");
    expect([typeLabel("cobertura"), typeLabel("casa_condominio"), typeLabel(null)]).toEqual(["Cobertura", "Casa em condomínio", "Imóvel"]);
  });
});
