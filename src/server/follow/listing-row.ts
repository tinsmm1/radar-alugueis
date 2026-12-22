import "server-only";
import type { listings } from "@/db/schema";
import type { NormalizedListing } from "@/domain/listing";

/** Stored listing → the shape the ingestion takes. */
export function toNormalized(l: typeof listings.$inferSelect): NormalizedListing {
  return {
    externalId: l.externalId, url: l.url, title: l.title, description: l.description, type: l.type as NormalizedListing["type"], purposes: l.purposes as NormalizedListing["purposes"],
    rentCents: l.rentCents, salePriceCents: l.salePriceCents, condoCents: l.condoCents, iptuCents: l.iptuCents, iptuPeriod: l.iptuPeriod as NormalizedListing["iptuPeriod"], otherFeesCents: l.otherFeesCents, feesNote: l.feesNote,
    areaM2: l.areaM2, bedrooms: l.bedrooms, suites: l.suites, bathrooms: l.bathrooms, parking: l.parking, features: l.features as NormalizedListing["features"], advertiserType: l.advertiserType as NormalizedListing["advertiserType"],
    advertiserName: l.advertiserName, photos: l.photos, street: l.street, number: l.number, neighborhood: l.neighborhood, city: l.city, postalCode: l.postalCode, lat: l.lat, lng: l.lng, addressHidden: l.addressHidden, floor: l.floor,
  };
}
