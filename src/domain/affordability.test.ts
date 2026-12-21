import { describe, expect, it } from "vitest";
import { cashFit, maxPriceFor } from "./affordability";

describe("cash affordability", () => {
  const p = { savingsCents: 65_000_000 };
  it("compares the total, not just the price, with the reserve", () => {
    expect(cashFit(60_000_000, p).fit).toBe("cabe");
    expect(cashFit(64_000_000, p)).toMatchObject({ fit: "apertado", gapCents: 64_000_000 + 1_920_000 + 2 * 582_670 - 65_000_000 });
    expect(cashFit(80_000_000, p).fit).toBe("nao_cabe");
    expect(cashFit(maxPriceFor(p)!, p).fit).toBe("cabe");
  });
  it("asks for the reserve when it is unknown", () => {
    expect(cashFit(60_000_000, { savingsCents: null })).toMatchObject({ fit: "sem_dados", gapCents: null, maxPriceCents: null });
  });
});
