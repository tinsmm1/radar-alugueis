import { describe, expect, it } from "vitest";
import { twoBedroomCase, type TwoBedroomInput } from "./two-bedrooms";

const none: TwoBedroomInput = { belowM2Pct: 0, salePriceCents: 60_000_000, twoBedMedianCents: 60_000_000, location: "boa", condition: null, conditionSource: null };
const run = (over: Partial<TwoBedroomInput>) => twoBedroomCase({ ...none, ...over });

describe("two-bedroom compensations", () => {
  it("nothing special is not worthwhile", () => {
    expect(run({})).toEqual({ worthwhile: false, reasons: [], strength: 0 });
    expect(run({ belowM2Pct: null, salePriceCents: null, twoBedMedianCents: null, location: null }).worthwhile).toBe(false);
    expect(run({ condition: "conservado", conditionSource: "dono" }).worthwhile).toBe(false);
  });
  it("cheaper by at least 10%, per m² or in total", () => {
    expect(run({ belowM2Pct: 10 }).reasons).toEqual(["10% mais barato que os de 2 quartos parecidos"]);
    expect(run({ salePriceCents: 53_000_000 }).worthwhile).toBe(true);
    expect(run({ belowM2Pct: 9.9 }).worthwhile).toBe(false);
  });
  it("a suspiciously low price is not a compensation", () => {
    expect(run({ belowM2Pct: 40 }).worthwhile).toBe(false);
    expect(run({ belowM2Pct: 40, salePriceCents: 50_000_000 }).worthwhile).toBe(false);
  });
  it("excellent location and condition count; the ad's word counts half", () => {
    expect(run({ location: "excelente" }).strength).toBe(1);
    expect(run({ condition: "reformado", conditionSource: "dono" })).toMatchObject({ reasons: ["reformado"], strength: 1 });
    expect(run({ condition: "novo", conditionSource: "anuncio" })).toMatchObject({ reasons: ["novo segundo o anúncio (confira nas fotos)"], strength: 0.5 });
  });
});
