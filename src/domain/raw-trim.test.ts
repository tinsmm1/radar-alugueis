import { expect, it } from "vitest";
import { trimRaw } from "./raw-trim";

it("drops contacts, licence numbers, photos and texts, at any depth", () => {
  const out = trimRaw({
    id: "1", price: 500000, iptu: null, amenities: ["POOL"], photos: ["https://x/1.jpg"], photo: "https://x/1.jpg", description: "longa", title: "x".repeat(500), advertiser_name: "Imobiliária",
    advertiser_license_number: "7357", advertiserCreci: "J-1", advertiser_whatsapp: "31999998888", advertiserPhones: ["31999998888"], account: { name: "A", emails: ["a@b.c"], medias: [1] },
  });
  expect(out).toEqual({ id: "1", price: 500000, amenities: ["POOL"], title: "x".repeat(200), advertiser_name: "Imobiliária", account: { name: "A" } });
});
