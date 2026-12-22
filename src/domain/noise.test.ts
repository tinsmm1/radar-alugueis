import { describe, expect, it } from "vitest";
import { detectFloor, parseFloor } from "./floor";
import { isOnRoad, noiseReading, worstNoise, type NoiseInput } from "./noise";

const WERNECK = "Avenida Professor Mário Werneck";
const onWerneck = (floor: number | null, band: NoiseInput["band"] = null) => noiseReading({ road: WERNECK, roadClass: "secondary", distanceM: 12, onIt: true, floor, band });

describe("noise calibration (owner's reference streets)", () => {
  it("Mário Werneck: floors 1 to 3 noisy, 4 to 6 moderate, 7 up fine", () => {
    expect([1, 2, 3].map((f) => onWerneck(f).level)).toEqual(["alto", "alto", "alto"]);
    expect([4, 6].map((f) => onWerneck(f).level)).toEqual(["moderado", "moderado"]);
    expect(onWerneck(8)).toMatchObject({ level: "baixo", reason: `Na ${WERNECK}, movimentada; 8º andar ameniza` });
  });
  it("unknown floor on the avenue is moderate and asks to check", () => {
    expect(onWerneck(null)).toMatchObject({ level: "moderado", reason: expect.stringContaining("confira o andar") });
    expect(onWerneck(null, "alto").level).toBe("baixo");
    expect(onWerneck(null, "baixo").level).toBe("alto");
  });
  it("Rua Vitório Magnavaca, near Werneck but off it, beats both", () => {
    const quiet = noiseReading({ road: WERNECK, roadClass: "secondary", distanceM: 90, onIt: false, floor: 2 });
    expect(quiet.level).toBe("baixo");
    expect(quiet.reason).toBe(`A 90 m da ${WERNECK}, em rua tranquila: perto do comércio, fora do barulho`);
    expect(quiet.score).toBeGreaterThan(onWerneck(12).score);
    expect(quiet.score).toBeGreaterThan(onWerneck(2).score);
  });
  it("a tertiary street counts less, and the noisiest road wins", () => {
    const tertiary: NoiseInput = { road: "Rua B", roadClass: "tertiary", distanceM: 5, onIt: true, floor: 2 };
    expect(noiseReading(tertiary).level).toBe("moderado");
    expect(worstNoise([{ road: "Av. A", roadClass: "primary", distanceM: 300, onIt: false, floor: 2 }, tertiary])?.road).toBe("Rua B");
    expect(worstNoise([])).toBeNull();
  });
});

describe("own street", () => {
  it("the name decides when known, titles and abbreviations aside", () => {
    expect(isOnRoad("Av. Prof. Mário Werneck, 1200", WERNECK, 40)).toBe(true);
    expect(isOnRoad("Rua Vitório Magnavaca", WERNECK, 15)).toBe(false);
    expect(isOnRoad(null, WERNECK, 15)).toBe(true);
    expect(isOnRoad(null, WERNECK, 60)).toBe(false);
  });
});

describe("floor in text", () => {
  it.each([["Apartamento no 3º andar", 3], ["localizado no 12o andar com vista", 12], ["terceiro andar, sol da manhã", 3], ["Apartamento térreo com quintal", 0]])("%s", (t, f) => expect(detectFloor(t).floor).toBe(f));
  it.each(["2 apartamentos por andar", "prédio de 3 andares", "salão de festas no 1º andar", "3 andar(es)", "Lazer no térreo", "1º andar com sala, 2º andar com quartos", "", null])("unknown: %s", (t) => expect(detectFloor(t).floor).toBeNull());
  it("andar alto and baixo are bands, not numbers", () => {
    expect(detectFloor("Andar alto, nascente")).toEqual({ floor: null, band: "alto" });
    expect(detectFloor("andar baixo")).toEqual({ floor: null, band: "baixo" });
  });
  it("a source's 0 is unknown, not the ground floor", () => {
    expect([0, "0", "", null, 200, 4, "7"].map(parseFloor)).toEqual([null, null, null, null, null, 4, 7]);
  });
});
