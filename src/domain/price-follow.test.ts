import { describe, expect, it } from "vitest";
import { awayText, changeOf, checkedLabel, condoText, dropDetail, dropsTitle, dropTitle, followedNotice, hasDropped, isNewDrop, priceAt, type DropPayload, type PriceFollow } from "./price-follow";

const at = (d: number) => new Date(Date.UTC(2026, 11, d, 12));
const place = { street: "Rua X", neighborhood: "Buritis", title: "Apartamento" };
const drop: DropPayload = { favorite: true, mode: "compra", oldCents: 70_000_000, priceCents: 68_000_000, dropBp: 286, priceM2Cents: 747_300, startCents: 71_000_000 };
const follow: PriceFollow = { since: at(1), startCents: 70_000_000, currentCents: 70_000_000, startCondoCents: 80_000, condoCents: 80_000, lastDrop: null, unseenDropCents: null, checkedAt: at(1) };

describe("price follow-up", () => {
  it("knows the price when he started following, one price per ad", () => {
    const points = [{ ad: "zap:1", at: at(1), cents: 70 }, { ad: "zap:1", at: at(3), cents: 65 }, { ad: "l9", at: at(2), cents: 68 }, { ad: "l9", at: at(2), cents: null }];
    expect(priceAt(points, at(1))).toBe(70);
    expect(priceAt(points, at(2))).toBe(68);
    expect(priceAt(points, at(4))).toBe(65);
    // The same ad getting dearer replaces its old price.
    expect(priceAt([{ ad: "a", at: at(1), cents: 60 }, { ad: "a", at: at(2), cents: 70 }], at(3))).toBe(70);
    expect(priceAt(points, new Date(0))).toBe(70);
    expect(priceAt([], at(1))).toBeNull();
  });

  it("announces only real drops, never the same price twice", () => {
    expect(isNewDrop(70, 68, [])).toBe(true);
    expect(isNewDrop(70, 68, [68])).toBe(false);
    expect(isNewDrop(68, 66, [68])).toBe(true);
    expect(isNewDrop(68, 70, [])).toBe(false);
    expect(isNewDrop(null, 70, [])).toBe(false);
    expect(isNewDrop(70, null, [])).toBe(false);
  });

  it("writes the notice", () => {
    expect(dropTitle(drop, place)).toBe("Baixou R$ 20.000: Rua X, Buritis");
    expect(dropDetail(drop)).toBe("De R$ 700.000 para R$ 680.000 (2,9% a menos) · R$ 7.473/m² · R$ 30.000 a menos desde que você acompanha (4,2%)");
    expect(dropDetail({ ...drop, startCents: 70_000_000 })).not.toContain("acompanha");
    expect(followedNotice("baixa_preco", drop, place)?.title).toContain("Baixou");
    expect(followedNotice("baixa_preco", { search: "x" }, place)).toBeNull();
    expect(awayText("indisponivel", {}, place).detail).toContain("não quer dizer que foi vendido");
    expect(awayText("indisponivel", { others: 2 }, place).detail).toContain("outros 2 anúncios");
    expect(awayText("indisponivel", { reason: "favoritos" }, place).title).toContain("Saiu dos seus favoritos");
    expect([dropsTitle(1), dropsTitle(2)]).toEqual(["1 favorito baixou de preço", "2 favoritos baixaram de preço"]);
  });

  it("filters who dropped, tells the condo change and the age of the check", () => {
    expect(hasDropped(follow)).toBe(false);
    expect(hasDropped({ ...follow, currentCents: 69_000_000 })).toBe(true);
    expect(hasDropped({ ...follow, currentCents: 72_000_000, lastDrop: { cents: 1, at: at(2) } })).toBe(true);
    expect(hasDropped(null)).toBe(false);
    expect(condoText(follow)).toBeNull();
    expect(condoText({ ...follow, condoCents: 90_000 })).toBe("Condomínio subiu de R$ 800 para R$ 900");
    expect(changeOf(0, 5)).toBeNull();
    expect(checkedLabel(at(1), at(1))).toBe("preço conferido hoje");
    // 23:00 and 01:00 in São Paulo are different days.
    expect(checkedLabel(new Date("2026-12-02T02:00:00Z"), new Date("2026-12-02T04:00:00Z"))).toBe("preço conferido ontem");
    expect(checkedLabel(at(1), at(5))).toBe("preço conferido há 4 dias");
  });
});
