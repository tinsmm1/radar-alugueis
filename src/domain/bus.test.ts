import { describe, expect, it } from "vitest";
import { busReading } from "./bus";

describe("busReading", () => {
  it("gives full points up to 600 m, wherever the stop is", () => {
    expect(busReading(180, 6)).toEqual({ points: 3, max: 3, within: true, text: "Ponto de ônibus a 180 m, 6 pontos em até 600 m" });
    expect(busReading(0, 1).points).toBe(3);
    expect(busReading(600, 1)).toMatchObject({ points: 3, within: true, text: "Ponto de ônibus a 600 m, 1 ponto em até 600 m" });
  });

  it("decays to zero at 1200 m and stays there", () => {
    expect(busReading(601, 0)).toMatchObject({ points: 3, within: false });
    expect(busReading(900, 0)).toMatchObject({ points: 1.5, text: "Ponto de ônibus mais próximo a 900 m, nenhum em até 600 m" });
    expect(busReading(1200, 0).points).toBe(0);
    expect(busReading(5000, 0).points).toBe(0);
  });

  it("is neutral without data", () => {
    for (const d of [null, undefined, Number.NaN, -1]) expect(busReading(d, null)).toMatchObject({ points: null, within: false });
  });

  it("omits an unknown count", () => {
    expect(busReading(200, null).text).toBe("Ponto de ônibus a 200 m");
  });
});
