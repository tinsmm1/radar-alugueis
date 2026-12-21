CREATE TABLE "places" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"address" text,
	"neighborhood" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"geom" geometry(Point,4326) NOT NULL,
	"source" text NOT NULL,
	"ref" text NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "property_tracking" (
	"property_id" integer PRIMARY KEY NOT NULL,
	"stage" text DEFAULT 'analise' NOT NULL,
	"rating" smallint,
	"note" text,
	"discard_reason" text,
	"sent_to_broker_at" timestamp with time zone,
	"folder" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" serial PRIMARY KEY NOT NULL,
	"property_id" integer NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'agendada' NOT NULL,
	"broker_name" text,
	"broker_phone" text,
	"comment" text,
	"rating" smallint,
	"checklist" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "walk_routes" (
	"key" text PRIMARY KEY NOT NULL,
	"distance_m" integer NOT NULL,
	"duration_s" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "places_summary" jsonb;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "location_score" smallint;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "gym_walk_m" integer;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "in_region" boolean;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "places_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "property_tracking" ADD CONSTRAINT "property_tracking_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "places_ref" ON "places" USING btree ("ref");--> statement-breakpoint
CREATE INDEX "places_geom" ON "places" USING gist ("geom");--> statement-breakpoint
CREATE INDEX "places_kind" ON "places" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "property_tracking_stage" ON "property_tracking" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "visits_property" ON "visits" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "visits_scheduled" ON "visits" USING btree ("scheduled_at");--> statement-breakpoint
CREATE INDEX "properties_location_score" ON "properties" USING btree ("location_score");--> statement-breakpoint
CREATE INDEX "properties_gym_walk" ON "properties" USING btree ("gym_walk_m");