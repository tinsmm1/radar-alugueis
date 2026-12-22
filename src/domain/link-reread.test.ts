import { describe, expect, it } from "vitest";
import { addDays, applyReading, firstRead, isDue, linkState, readLinkState, refusesServers } from "./link-reread";

const D = "2026-12-21";
describe("daily re-reading of links", () => {
  it("never asks the portals that refuse servers", () => {
    expect(["https://www.zapimoveis.com.br/imovel/1", "https://vivareal.com.br/x", "https://mg.olx.com.br/x", "not a url"].every(refusesServers)).toBe(true);
    expect(refusesServers("https://imobiliaria.com.br/zapimoveis.com.br")).toBe(false);
  });

  it("at most once a day, waiting longer after each failure", () => {
    let r = firstRead(D, 70);
    expect(isDue(undefined, D)).toBe(true);
    expect(isDue(r, D)).toBe(false);
    expect(isDue(r, addDays(D, 1))).toBe(true);
    const waits: string[] = [];
    for (let i = 0; i < 5; i++) {
      r = applyReading(r, { kind: "falha" }, 70, D).read;
      waits.push(r.next);
    }
    expect(waits).toEqual([2, 4, 8, 15, 15].map((n) => addDays(D, n)));
    expect(applyReading(r, { kind: "preco", cents: 70 }, 70, D).read).toMatchObject({ fails: 0, next: addDays(D, 1) });
  });

  it("a price the owner corrected is not a change; a new page price is", () => {
    const r = firstRead(D, 72);
    expect(applyReading(r, { kind: "preco", cents: 72 }, 70, D)).toMatchObject({ price: null, confirmed: true });
    expect(applyReading(r, { kind: "preco", cents: 68 }, 70, D)).toMatchObject({ price: 68, confirmed: true });
    // Nothing to compare with yet: only sets the reference.
    expect(applyReading(firstRead(D, null), { kind: "preco", cents: 68 }, 70, D)).toMatchObject({ price: null, confirmed: false, read: { page: 68 } });
  });

  it("a huge jump needs a second reading; two 'not found' mean off the air once", () => {
    const first = applyReading(firstRead(D, 70), { kind: "preco", cents: 7 }, 70, D);
    expect(first).toMatchObject({ price: null, confirmed: false });
    expect(applyReading(first.read, { kind: "preco", cents: 7 }, 70, D).price).toBe(7);
    const a = applyReading(firstRead(D, 70), { kind: "sumiu" }, 70, D);
    const b = applyReading(a.read, { kind: "sumiu" }, 70, D);
    const c = applyReading(b.read, { kind: "sumiu" }, 70, D);
    expect([a.gone, b.gone, c.gone]).toEqual([false, true, false]);
  });

  it("unreadable state starts empty", () => {
    expect(readLinkState({ x: 1 })).toEqual({});
    expect(readLinkState(linkState({ a: firstRead(D, 1) }))).toEqual({ a: firstRead(D, 1) });
  });
});
