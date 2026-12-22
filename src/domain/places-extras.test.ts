import { describe, expect, it } from "vitest";
import { nearestOf } from "./places-extras";

const place = (name: string, walkM: number, method: "rota" | "estimativa" = "rota") => ({ id: 1, name, brand: null, address: null, lat: 0, lng: 0, walkM, walkMin: 5, method });

describe("nearestOf", () => {
  it("names the nearest of each kind and says when the metres are an estimate", () => {
    const raw = { approximate: false, nearby: { academia: [place("Smart Fit", 320), place("Bluefit", 500)], supermercado: [place("EPA", 210, "estimativa")], drogaria: [null] } };
    expect(nearestOf(raw)).toEqual({
      academia: { name: "Smart Fit", walkM: 320, walkMin: 5, about: false },
      supermercado: { name: "EPA", walkM: 210, walkMin: 5, about: true },
      drogaria: null, rede: null,
    });
    expect(nearestOf({ ...raw, approximate: true })?.academia?.about).toBe(true);
  });
  it("adds the nearest chain gym when the nearest one is not from a chain", () => {
    const n = nearestOf({ nearby: { academia: [place("Studio Zé", 100), place("Fox Fit", 700), place("Smart Fit Buritis", 480)] } });
    expect([n?.academia?.name, n?.rede?.name]).toEqual(["Studio Zé", "Smart Fit Buritis"]);
  });
  it("is null while the home was not analysed", () => expect([null, undefined, {}].map(nearestOf)).toEqual([null, null, null]));
});
