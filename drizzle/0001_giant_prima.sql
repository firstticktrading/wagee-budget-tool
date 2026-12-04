ALTER TYPE "public"."pricing_mode" ADD VALUE 'per_kg';--> statement-breakpoint
CREATE TABLE "package_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cafe_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"group_name" text NOT NULL,
	"name" text NOT NULL,
	"price_delta_cents" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catering_order_items" ADD COLUMN "option_snapshot" text;--> statement-breakpoint
ALTER TABLE "quote_items" ADD COLUMN "option_snapshot" text;--> statement-breakpoint
ALTER TABLE "package_options" ADD CONSTRAINT "package_options_cafe_id_cafes_id_fk" FOREIGN KEY ("cafe_id") REFERENCES "public"."cafes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_options" ADD CONSTRAINT "package_options_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "package_options_package_idx" ON "package_options" USING btree ("package_id","sort_order");