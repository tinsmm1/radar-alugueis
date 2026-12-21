import { boolean, doublePrecision, index, integer, jsonb, pgTable, serial, smallint, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { pointGeometry } from "./geo";
import { properties } from "./listings";

/** Everyday places used by the walking analysis: gyms (owner priority), supermarkets, drugstores, malls. */
export const places = pgTable(
  "places",
  {
    id: serial("id").primaryKey(),
    /** academia | supermercado | drogaria | shopping (src/domain/places.ts PLACE_KINDS). */
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    /** Chain name ("Smart Fit", "Verdemar"…) or null for independents. */
    brand: text("brand"),
    address: text("address"),
    neighborhood: text("neighborhood"),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    geom: pointGeometry("geom").notNull(),
    /** Where the record came from: site-oficial | totalpass | wellhub | osm | manual. */
    source: text("source").notNull(),
    /** Stable key of the seed record; manual places use "manual:<uuid>". */
    ref: text("ref").notNull(),
    /** Hidden by the owner (closed, wrong): never comes back from the seed. */
    hidden: boolean("hidden").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("places_ref").on(t.ref), index("places_geom").using("gist", t.geom), index("places_kind").on(t.kind)],
);

/** Walking distances already measured, by rounded origin and place position. */
export const walkRoutes = pgTable("walk_routes", {
  key: text("key").primaryKey(),
  distanceM: integer("distance_m").notNull(),
  durationS: integer("duration_s").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The owner's purchase funnel: one row per property being followed. */
export const propertyTracking = pgTable(
  "property_tracking",
  {
    propertyId: integer("property_id").primaryKey().references(() => properties.id, { onDelete: "cascade" }),
    /** analise | quero_visitar | agendado | visitado | proposta | descartado (src/domain/tracking.ts). */
    stage: text("stage").notNull().default("analise"),
    /** Owner's rating, 1 to 5. */
    rating: smallint("rating"),
    /** Owner's reading of the photos or visit: novo | reformado | conservado | precisa_reforma. */
    condition: text("condition"),
    /** Floor confirmed by the owner; wins over the listing's. */
    floor: smallint("floor"),
    note: text("note"),
    discardReason: text("discard_reason"),
    sentToBrokerAt: timestamp("sent_to_broker_at", { withTimezone: true }),
    /** ZAP favourites folder it came from, when imported. */
    folder: text("folder"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("property_tracking_stage").on(t.stage)],
);

export const visits = pgTable(
  "visits",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id").notNull().references(() => properties.id, { onDelete: "cascade" }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    /** agendada | realizada | cancelada */
    status: text("status").notNull().default("agendada"),
    brokerName: text("broker_name"),
    brokerPhone: text("broker_phone"),
    comment: text("comment"),
    rating: smallint("rating"),
    /** Answers of the visit checklist (src/domain/tracking.ts CHECKLIST). */
    checklist: jsonb("checklist"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("visits_property").on(t.propertyId), index("visits_scheduled").on(t.scheduledAt)],
);
