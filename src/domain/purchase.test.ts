import { describe, expect, it } from "vitest";
import { cashPurchase, maxCashPrice, notaryFee, pricePerM2 } from "./purchase";

const R = (reais: number) => Math.round(reais * 100);

describe("cash purchase", () => {
  it("adds ITBI and the official deed and registry brackets", () => {
    expect(cashPurchase(R(600_000))).toEqual({ priceCents: R(600_000), itbiCents: R(18_000), deedCents: R(5_826.7), registryCents: R(5_826.7), totalCents: R(629_653.4), feeBasis: "tabela" });
    expect(cashPurchase(R(700_000)).totalCents).toBe(R(732_653.4));
  });

  it("bracket limits: the lower one is exclusive, the upper one inclusive", () => {
    expect(notaryFee(R(560_000))).toEqual({ cents: R(5_600), basis: "estimativa" });
    expect(notaryFee(R(560_000.01))).toEqual({ cents: R(5_826.7), basis: "tabela" });
    expect(notaryFee(R(700_000))).toEqual({ cents: R(5_826.7), basis: "tabela" });
    expect(notaryFee(R(700_000.01))).toEqual({ cents: R(6_130.87), basis: "tabela" });
    expect(notaryFee(R(840_000)).basis).toBe("tabela");
    expect(notaryFee(R(840_000.01)).basis).toBe("estimativa");
  });

  it("typed values replace the calculated ones, zero included", () => {
    expect(cashPurchase(R(600_000), { itbiPct: 2.5, deedCents: 0, registryCents: R(6_000) })).toMatchObject({ itbiCents: R(15_000), deedCents: 0, registryCents: R(6_000), totalCents: R(621_000) });
    expect(cashPurchase(R(600_000), { deedCents: null }).deedCents).toBe(R(5_826.7));
  });

  it("highest price for the available money, costs included", () => {
    const max = maxCashPrice(R(650_000));
    expect(cashPurchase(max).totalCents).toBeLessThanOrEqual(R(650_000));
    expect(cashPurchase(max + 1).totalCents).toBeGreaterThan(R(650_000));
    expect(maxCashPrice(0)).toBe(0);
  });

  it("price per m²", () => {
    expect(pricePerM2(R(500_000), 80)).toBe(R(6_250));
    expect(pricePerM2(null, 80)).toBeNull();
  });
});
