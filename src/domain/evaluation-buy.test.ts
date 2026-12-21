import { describe, expect, it } from "vitest";
import { detectCondition } from "./condition";
import { evaluate, type EvalInput } from "./evaluation";
import { sizeFraction } from "./evaluation-buy";
import { decisiveArea, NO_AROUND, summarisePlaces } from "./location-score";
import type { NearbyPlace, PlacesSummary } from "./places";

const at = (walkM: number): NearbyPlace => ({ id: walkM, name: "Smart Fit", brand: null, address: null, lat: -19.94, lng: -43.94, walkM, walkMin: Math.round(walkM / 80), method: "rota" });
const places = (gym: number, vila: number): PlacesSummary => summarisePlaces({ academia: [at(gym)], supermercado: [at(400)], drogaria: [at(300)], shopping: [] }, { ...NO_AROUND, surroundings: decisiveArea([{ distanceM: vila, name: "Vila A", size: "grande" }]) }, false);
const base: EvalInput = {
  mode: "compra", priceVsMedianPct: 0, comparables: 12, comparableScope: "bairro", recentDropBp: null, costComplete: true, yieldBp: null, facts: null, risk: null, parking: 2, bedrooms: 3, featureCount: 4,
  areaM2: 90, exactLocation: true, sources: 1, condoVsMedianPct: 0, places: places(300, 900), condition: "conservado", conditionSource: "dono",
};
const score = (over: Partial<EvalInput>) => evaluate({ ...base, ...over }).score;
const part = (over: Partial<EvalInput>, key: string) => evaluate({ ...base, ...over }).parts.find((p) => p.key === key)!;

describe("purchase grade", () => {
  it("parts add up to 100 with location and size on top", () => {
    const e = evaluate({ ...base, expectCommute: true });
    expect(e.parts.map((p) => [p.key, p.max])).toEqual([["localizacao", 40], ["tamanho", 20], ["preco", 17], ["quartos", 10], ["imovel", 6], ["custos", 2], ["deslocamento", 5]]);
    expect(evaluate(base).parts.reduce((s, p) => s + p.max, 0)).toBe(100);
  });
  it("location outweighs price: a good street at a high price beats a bargain in a weak one", () => {
    expect(score({ priceVsMedianPct: -15 })).toBeGreaterThan(score({ priceVsMedianPct: 15, places: places(1600, 150) }));
  });
  it("size: 50 m² low, 90 m² good, still rising to 130 m²", () => {
    expect(sizeFraction(50)).toBeLessThan(0.2);
    expect(sizeFraction(90)).toBe(0.75);
    expect(sizeFraction(110)).toBeGreaterThan(sizeFraction(90));
    expect([130, 200].map(sizeFraction)).toEqual([1, 1]);
  });
  it("3 or more bedrooms take the full part; 2 depend on the compensations", () => {
    const pts = (over: Partial<EvalInput>) => { const p = part(over, "quartos"); return p.points / p.max; };
    expect(pts({ bedrooms: 3 })).toBe(1);
    expect(pts({ bedrooms: 5 })).toBe(1);
    expect(pts({ bedrooms: 1 })).toBe(0);
    const plain = pts({ bedrooms: 2, places: places(1000, 300) });
    const all = pts({ bedrooms: 2, priceVsMedianPct: 15, condition: "reformado" });
    expect(plain).toBeCloseTo(0.2, 1);
    expect(all).toBeCloseTo(0.7, 1);
  });
  it("2 bedrooms without a compensation stay at C and say why", () => {
    const e = evaluate({ ...base, bedrooms: 2, areaM2: 130, priceVsMedianPct: 9, places: { ...places(300, 900), label: "boa" }, condition: null });
    expect(e).toMatchObject({ grade: "C", score: 64, twoBedroom: { worthwhile: false } });
    expect(e.cons.join(" ")).toMatch(/2 quartos sem compensação.*Se for reformado, marque e a nota sobe/);
    expect(evaluate({ ...base, bedrooms: 3 }).twoBedroom).toBeNull();
  });
  it("a distant 2-bedroom at an average price loses to a 3-bedroom at the same price", () => {
    const distant: Partial<EvalInput> = { places: places(1200, 400), condition: null };
    expect(score({ ...distant, bedrooms: 2, areaM2: 80 })).toBeLessThan(score({ ...distant, bedrooms: 3, areaM2: 90 }));
  });
  it("a renovated 2-bedroom in an excellent location beats an average distant 3-bedroom", () => {
    const e = evaluate({ ...base, bedrooms: 2, areaM2: 80, condition: "reformado" });
    expect(e.pros.join(" ")).toMatch(/2 quartos que compensam: localização excelente, reformado\./);
    expect(e.score).toBeGreaterThan(score({ bedrooms: 3, areaM2: 95, places: places(1200, 400), condition: null }));
  });
  it("says 3 quartos pelo preço de 2 only against a known median", () => {
    const pros = (salePriceCents: number, twoBedMedianCents: number | null) => evaluate({ ...base, salePriceCents, twoBedMedianCents }).pros;
    expect(pros(50_000_000, 50_000_000)).toContain("3 quartos pelo preço de 2.");
    expect(pros(51_000_000, 50_000_000)).toContain("3 quartos.");
    expect(pros(50_000_000, null)).toContain("3 quartos.");
  });
  it("fewer than 2 parking spaces cap the grade at C; unknown only asks to confirm", () => {
    const top: Partial<EvalInput> = { areaM2: 130, bedrooms: 4, priceVsMedianPct: 20, condition: "novo" };
    expect(evaluate({ ...base, ...top }).grade).toBe("A");
    for (const parking of [0, 1]) {
      const e = evaluate({ ...base, ...top, parking });
      expect(e.grade).toBe("C");
      expect(e.cons[0]).toMatch(/o mínimo é 2/);
    }
    const unknown = evaluate({ ...base, ...top, parking: null });
    expect(unknown.grade).toBe("A");
    expect(unknown.cons.join(" ")).toMatch(/confirme as vagas/);
  });
  it("unknown location is neutral and lowers the confidence", () => {
    const e = evaluate({ ...base, places: null });
    expect(e.parts[0].points).toBe(Math.round(e.parts[0].max / 2));
    expect(e.confidence).toBe("baixa");
    expect(evaluate(base).confidence).toBe("alta");
    expect(evaluate({ ...base, condition: null }).confidence).toBe("media");
  });
  it("renovated helps, needing work hurts, and the owner's word weighs more", () => {
    const pts = (c: EvalInput["condition"], s: EvalInput["conditionSource"]) => part({ condition: c, conditionSource: s }, "imovel").points;
    expect(pts("novo", "dono")).toBeGreaterThan(pts("novo", "anuncio"));
    expect(pts("reformado", "anuncio")).toBeGreaterThan(part({ condition: null }, "imovel").points);
    expect(pts("precisa_reforma", "dono")).toBeLessThan(2);
  });
  it("geographic risk never changes the grade", () => {
    const e = evaluate({ ...base, risk: { score: 90, level: "alto", confidence: "normal", reasons: ["inundação: suscetibilidade alta"] } });
    expect(e.score).toBe(evaluate(base).score);
    expect(e.riskNote).toMatch(/inundação/);
  });
  it("explains the gym and the entorno as distances", () => {
    expect(evaluate(base).pros.join(" ")).toMatch(/Academia mais próxima \(Smart Fit\) a 300 m a pé/);
    expect(evaluate({ ...base, places: places(300, 150) }).cons.join(" ")).toMatch(/150 m de Vila A/);
  });
});

describe("condition in the listing text", () => {
  it.each([
    ["Apartamento totalmente reformado, pronto para morar", "reformado"], ["Apartamento novo, nunca habitado", "novo"], ["Prédio novo com lazer", "novo"], ["Precisa de reforma, ótimo preço", "precisa_reforma"],
    ["Ideal para reformar", "precisa_reforma"], ["Não foi reformado", null], ["Apartamento Nova Suíça 3 quartos", null], ["Apartamento com novo preço", null], ["Banheiro reformado e sala ampla", null],
    ["Prédio reformado", null], ["Não precisa de reforma, é só entrar", null], ["Sem necessidade de obras", null], ["Edifício Novo Horizonte, 3 quartos", null], ["Apartamento com armários novos", null],
    ["Apartamento no bairro Novo São Lucas", null], ["Imóvel não é novo", null], ["Apartamento reformado, não precisa de obras", "reformado"], ["Apartamento 3 quartos todo reformado", "reformado"], ["Prédio novo com elevador", "novo"], ["Apartamento novo, precisa de reforma", null], ["O melhor condomínio no estado de Minas", null], ["", null],
  ])("%s → %s", (text, expected) => expect(detectCondition(text)).toBe(expected));
});
