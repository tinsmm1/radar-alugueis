import { describe, expect, it } from "vitest";
import { readAccess } from "./access";
import { EMPTY_BOARD_FILTER, matchesBoard, sortBoard, type BoardItem } from "./board";
import { brokerMessage, whatsappNumber, whatsappUrl } from "./broker";
import { noiseOf, placesOf, surroundingsOf } from "./places-extras";
import { compactChecklist, isLargeArea, parseChecklist, stageAfterCancel } from "./tracking";

const item = (over: Partial<BoardItem>): BoardItem => ({
  id: 1, title: "Apto", photo: null, regional: "Centro-Sul", neighborhood: "Sion", street: "Rua A", number: "1", lat: null, lng: null, geoPrecision: null, addressHidden: false,
  salePriceCents: 60_000_000, salePriceM2Cents: null, areaM2: 95, bedrooms: 3, parking: 1, url: "https://ex.com/1", status: "ativo", isDemo: false, stage: "analise", rating: null, condition: null,
  note: null, discardReason: null, sentToBrokerAt: null, updatedAt: new Date(0), gymWalkM: 400, nearest: null, locationScore: null, evalScore: null, locationLabel: null, approximate: false, surroundingsM: null, nextVisit: null, ...over,
});

describe("stages and checklist", () => {
  it("cancelling only moves a property that was waiting for that visit", () => {
    expect(stageAfterCancel("agendado", { pending: 0, done: 0 })).toBe("quero_visitar");
    expect(stageAfterCancel("agendado", { pending: 0, done: 1 })).toBe("visitado");
    expect(stageAfterCancel("agendado", { pending: 1, done: 0 })).toBe("agendado");
    expect(stageAfterCancel("proposta", { pending: 0, done: 0 })).toBe("proposta");
  });
  it("large means above 90 m², not 90", () => expect([90, 90.5, null].map(isLargeArea)).toEqual([false, true, false]));
  it("drops empty answers and survives malformed data", () => {
    expect(compactChecklist({ items: { sol: { note: "" }, vaga: { status: "ruim" } }, renovationCents: null })).toEqual({ items: { vaga: { status: "ruim" } }, renovationCents: null });
    expect(compactChecklist({ items: {}, renovationCents: null })).toBeNull();
    expect(parseChecklist({ items: { inventado: { status: "bom" } } })).toBeNull();
    expect(parseChecklist(null)).toBeNull();
  });
});

describe("board", () => {
  it("limits never let unknown values pass", () => {
    const f = EMPTY_BOARD_FILTER;
    expect(matchesBoard(item({}), f)).toBe(true);
    expect(matchesBoard(item({ areaM2: null }), { ...f, areaMin: 90 })).toBe(false);
    expect(matchesBoard(item({}), { ...f, priceMax: 600_000 })).toBe(true);
    expect(matchesBoard(item({ salePriceCents: null }), { ...f, priceMax: 600_000 })).toBe(false);
    expect(matchesBoard(item({ gymWalkM: 601 }), { ...f, gymOnFoot: true })).toBe(false);
    expect(matchesBoard(item({}), { ...f, surroundingsMin: 300 })).toBe(false);
    expect(matchesBoard(item({ surroundingsM: 300 }), { ...f, surroundingsMin: 300, bairro: "SION" })).toBe(true);
  });
  it("visits come in date order whatever the sort; unknown values go last", () => {
    const v = (id: number, day: number) => item({ id, nextVisit: { id, at: new Date(day) } });
    expect(sortBoard([v(1, 9), item({ id: 2 }), v(3, 5)], "agendado", "area").map((i) => i.id)).toEqual([3, 1, 2]);
    expect(sortBoard([item({ id: 1, areaM2: null }), item({ id: 2, areaM2: 70 }), item({ id: 3, areaM2: 120 })], "analise", "area").map((i) => i.id)).toEqual([3, 2, 1]);
  });
});

describe("broker message", () => {
  it("lists link, address and price of each home", () => {
    const text = brokerMessage([item({}), item({ addressHidden: true, url: null, salePriceCents: null })]);
    expect(text).toContain("1. Apto\nRua A, 1, Sion, Belo Horizonte, MG\nR$ 600.000, 95 m², 3 quartos, 1 vaga\nhttps://ex.com/1");
    expect(text).toContain("2. Apto\nSion (endereço não divulgado no anúncio)\n95 m², 3 quartos, 1 vaga\nSem link do anúncio");
    expect(text).not.toContain("—");
  });
  it("normalises phones and encodes the text", () => {
    expect(["(31) 99999-1234", "+55 31 99999-1234", "031999991234", "9999-1234", ""].map(whatsappNumber)).toEqual(["5531999991234", "5531999991234", "5531999991234", null, null]);
    expect(whatsappUrl("a & b\nc", null)).toBe("https://wa.me/?text=a%20%26%20b%0Ac");
  });
});

it("reads optional surroundings and noise defensively", () => {
  expect(surroundingsOf({ surroundings: { distanceM: 450, name: "", score: 70 } })).toEqual({ distanceM: 450, name: null, score: 70 });
  for (const bad of [null, {}, { surroundings: null }, { surroundings: { distanceM: "450" } }]) expect(surroundingsOf(bad)).toBeNull();
  expect(noiseOf({ noise: { level: "alto", road: "Av. X", distanceM: null, reason: "Avenida" } })?.level).toBe("alto");
  expect(noiseOf({ noise: { level: "altíssimo" } })).toBeNull();
  expect(placesOf({ score: 3 })).toBeNull();
});

it("an access ends after 30 minutes without opening the page", () => {
  const min = 60_000;
  const first = readAccess(undefined, 100 * min);
  expect(first.since).toBeNull();
  const reload = readAccess(first.value, 110 * min);
  expect(reload.since).toBeNull();
  const next = readAccess(reload.value, 500 * min);
  expect(next.since).toBe(110 * min);
  expect(readAccess(next.value, 510 * min).since).toBe(110 * min);
  expect(readAccess("lixo", 5).since).toBeNull();
});
