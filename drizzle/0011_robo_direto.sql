-- The ZAP source runs the cheap store robot directly (src/domain/collect-actors.ts) instead of a task of the owner's
-- Apify account. The Apify source with most listings is kept, so its history goes on; the others are paused, not removed.
UPDATE "sources" SET "url" = 'robo:omkar-cloud~zap-imoveis-scraper', "name" = 'ZAP Imóveis', "status" = 'ativa', "last_error" = NULL, "consecutive_failures" = 0
WHERE "id" = (
  SELECT s."id" FROM "sources" s WHERE s."adapter" = 'apify'
  ORDER BY (s."url" LIKE 'robo:%') DESC, (SELECT count(*) FROM "listings" l WHERE l."source_id" = s."id") DESC, s."id" LIMIT 1
);
--> statement-breakpoint
UPDATE "sources" SET "status" = 'pausada' WHERE "adapter" = 'apify' AND "url" NOT LIKE 'robo:%';
