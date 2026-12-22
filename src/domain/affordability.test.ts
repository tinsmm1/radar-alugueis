import { expect, it } from "vitest";
import { maxPriceFor } from "./affordability";
import { cashPurchase } from "./purchase";

it("the highest price leaves room for the taxes and fees", () => {
  const max = maxPriceFor({ savingsCents: 65_000_000 })!;
  expect(max).toBeLessThan(65_000_000);
  expect(cashPurchase(max).totalCents).toBeLessThanOrEqual(65_000_000);
  expect(maxPriceFor({ savingsCents: null })).toBeNull();
});
