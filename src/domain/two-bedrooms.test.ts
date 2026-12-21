import { describe, expect, it } from "vitest";
import { twoBedroomCase } from "./two-bedrooms";

const part = (key: string, points: number, max: number) => ({ key, label: key, points, max });

describe("two bedrooms worth it", () => {
  it("uses the case stored with the evaluation, whatever its shape", () => {
    expect(twoBedroomCase({ twoBedroomCase: ["reformado"] })).toEqual(["reformado"]);
    expect(twoBedroomCase({ twoBedroomCase: "ótima localização" })).toEqual(["ótima localização"]);
    expect(twoBedroomCase({ twoBedroomCase: { worth: true, reasons: ["preço"] } })).toEqual(["preço"]);
    for (const none of [null, false, [], { worth: false, reasons: ["preço"] }]) expect(twoBedroomCase({ twoBedroomCase: none, score: 90, parts: [part("preco", 50, 50)] })).toBeNull();
  });
  it("otherwise needs a good grade and a strong price, location or home", () => {
    expect(twoBedroomCase({ score: 70, parts: [part("localizacao", 36, 40), part("preco", 10, 18), part("imovel", 7, 7)] })).toEqual(["ótima localização", "imóvel em ótimo estado"]);
    expect(twoBedroomCase({ score: 60, parts: [part("localizacao", 40, 40)] })).toBeNull();
    expect(twoBedroomCase({ score: 70, parts: [part("tamanho", 25, 25)] })).toBeNull();
    expect(twoBedroomCase({ score: 80, parts: [part("imovel", 10, 10)] })).toBeNull();
    expect([twoBedroomCase(null), twoBedroomCase("x"), twoBedroomCase({ score: 90 })]).toEqual([null, null, null]);
  });
});
