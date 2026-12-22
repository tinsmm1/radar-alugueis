-- Purchase-only Radar: removes rent-only listings and homes that are not apartments.
-- Data only (plus one archive table), every statement can run again without effect. A property the owner follows
-- (favourite, funnel, visit or sale price watch) and its listings are never deleted.
SET LOCAL lock_timeout = '30s';
--> statement-breakpoint
-- Everything this migration deletes or empties is copied first, so it can be undone by hand.
CREATE TABLE IF NOT EXISTS "arquivo_aluguel" ("tabela" text NOT NULL, "id" bigint NOT NULL, "linha" jsonb NOT NULL, "arquivado_em" timestamptz NOT NULL DEFAULT now(), PRIMARY KEY ("tabela", "id"));
--> statement-breakpoint
INSERT INTO "arquivo_aluguel" ("tabela", "id", "linha")
SELECT 'listings', l."id", to_jsonb(l) FROM "listings" l
WHERE 'aluguel' = ANY(l."purposes") OR l."rent_cents" IS NOT NULL OR l."sale_price_cents" IS NULL OR (l."type" IS NOT NULL AND l."type" NOT IN ('apartamento', 'cobertura', 'area_privativa'))
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "arquivo_aluguel" ("tabela", "id", "linha")
SELECT 'price_history', h."id", to_jsonb(h) FROM "price_history" h JOIN "arquivo_aluguel" a ON a."tabela" = 'listings' AND a."id" = h."listing_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "arquivo_aluguel" ("tabela", "id", "linha")
SELECT 'properties', p."id", to_jsonb(p) FROM "properties" p
WHERE p."for_rent" OR p."rent_cents" IS NOT NULL OR p."type" IS NULL OR p."type" NOT IN ('apartamento', 'cobertura', 'area_privativa') OR NOT EXISTS (SELECT 1 FROM "listings" l WHERE l."property_id" = p."id")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "arquivo_aluguel" ("tabela", "id", "linha")
SELECT 'price_watches', w."id", to_jsonb(w) FROM "price_watches" w WHERE w."mode" = 'aluguel'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Duplex was a type of its own: it is a penthouse only when the ad says so, otherwise an apartment.
UPDATE "listings" SET "type" = CASE WHEN concat_ws(' ', "title", "description") ~* 'cobertura duplex|duplex (de |na |em )?cobertura' OR "title" ~* '\mcobertura\M' THEN 'cobertura' ELSE 'apartamento' END WHERE "type" = 'duplex';
--> statement-breakpoint
UPDATE "properties" p SET "type" = CASE WHEN EXISTS (SELECT 1 FROM "listings" l WHERE l."property_id" = p."id" AND l."type" = 'cobertura') THEN 'cobertura' ELSE 'apartamento' END WHERE p."type" = 'duplex';
--> statement-breakpoint
-- Offered both ways: only the sale stays.
UPDATE "listings" SET "purposes" = '{compra}', "rent_cents" = NULL WHERE 'compra' = ANY("purposes") AND "sale_price_cents" IS NOT NULL AND ("rent_cents" IS NOT NULL OR 'aluguel' = ANY("purposes"));
--> statement-breakpoint
-- Rent-only listings and other types, except those of followed properties (price history goes along by cascade).
DELETE FROM "listings" l
WHERE (NOT ('compra' = ANY(l."purposes")) OR l."sale_price_cents" IS NULL OR (l."type" IS NOT NULL AND l."type" NOT IN ('apartamento', 'cobertura', 'area_privativa')))
  AND NOT EXISTS (SELECT 1 FROM "favorites" f WHERE f."property_id" = l."property_id")
  AND NOT EXISTS (SELECT 1 FROM "property_tracking" t WHERE t."property_id" = l."property_id")
  AND NOT EXISTS (SELECT 1 FROM "visits" v WHERE v."property_id" = l."property_id")
  AND NOT EXISTS (SELECT 1 FROM "price_watches" w WHERE w."property_id" = l."property_id" AND w."mode" = 'compra');
--> statement-breakpoint
-- Properties left without any listing, same exceptions.
DELETE FROM "properties" p
WHERE NOT EXISTS (SELECT 1 FROM "listings" l WHERE l."property_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "favorites" f WHERE f."property_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "property_tracking" t WHERE t."property_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "visits" v WHERE v."property_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "price_watches" w WHERE w."property_id" = p."id" AND w."mode" = 'compra');
--> statement-breakpoint
-- Properties that had both deals (or lost a listing above): title, costs, status and counts now come from the cheapest sale listing.
UPDATE "properties" p SET
  "title" = coalesce(s."title", p."title"),
  "condo_cents" = s."condo_cents",
  "status" = s."status",
  "listing_count" = c."n",
  "source_keys" = c."keys",
  "for_rent" = false
FROM (
  SELECT DISTINCT ON (l."property_id") l."property_id", l."title", l."condo_cents", l."status"
  FROM "listings" l WHERE l."sale_price_cents" IS NOT NULL
  ORDER BY l."property_id", CASE l."status" WHEN 'ativo' THEN 0 WHEN 'possivelmente_indisponivel' THEN 1 ELSE 2 END, l."sale_price_cents", l."id"
) s, (
  SELECT l."property_id", count(*)::smallint AS "n", array_agg(DISTINCT src."key") AS "keys"
  FROM "listings" l JOIN "sources" src ON src."id" = l."source_id" GROUP BY l."property_id"
) c
WHERE p."for_sale" AND (p."for_rent" OR p."listing_count" <> c."n") AND s."property_id" = p."id" AND c."property_id" = p."id";
--> statement-breakpoint
-- Rent figures disappear from the aggregates.
UPDATE "properties" SET
  "for_rent" = false, "rent_cents" = NULL, "total_cents" = NULL, "cost_per_m2_cents" = NULL, "cost_status" = NULL, "initial_rent_cents" = NULL,
  "drop_bp" = NULL, "dropped_at" = NULL, "opportunity" = NULL, "opportunity_score" = 0, "rent_eval" = NULL, "rent_eval_score" = NULL,
  "est_rent_cents" = NULL, "gross_yield_bp" = NULL
WHERE "for_rent" OR "rent_cents" IS NOT NULL OR "total_cents" IS NOT NULL OR "cost_status" IS NOT NULL OR "initial_rent_cents" IS NOT NULL
  OR "opportunity" IS NOT NULL OR "rent_eval" IS NOT NULL OR "est_rent_cents" IS NOT NULL OR "gross_yield_bp" IS NOT NULL;
--> statement-breakpoint
-- Saved searches with a rent limit cannot be read as a purchase: their alerts stop (the search stays).
UPDATE "saved_searches" SET "notify_new" = false, "notify_drop" = false
WHERE "query" ~ '(^|&)(aluguelMin|aluguelMax|totalMin|totalMax|m2Max|modo=aluguel)' AND ("notify_new" OR "notify_drop");
