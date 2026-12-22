-- omkar-cloud's robot crashes on a listing whose "units_on_floor" is a number (its own dataset schema refuses it),
-- so no sweep ever finished. The other robot with the parking filter takes over.
UPDATE "sources" SET "url" = 'robo:dadocerto~zap-imoveis-scraper' WHERE "adapter" = 'apify' AND "url" = 'robo:omkar-cloud~zap-imoveis-scraper';
