CREATE TABLE "catering_order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cafe_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"staff_user_id" uuid,
	"from_status" "catering_order_status",
	"to_status" "catering_order_status",
	"refund_cents" integer,
	"refund_reference" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catering_orders" ADD COLUMN "refunded_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "catering_orders" ADD COLUMN "cancellation_reason" text;--> statement-breakpoint
ALTER TABLE "catering_order_events" ADD CONSTRAINT "catering_order_events_cafe_id_cafes_id_fk" FOREIGN KEY ("cafe_id") REFERENCES "public"."cafes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catering_order_events" ADD CONSTRAINT "catering_order_events_order_id_catering_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."catering_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catering_order_events" ADD CONSTRAINT "catering_order_events_staff_user_id_staff_users_id_fk" FOREIGN KEY ("staff_user_id") REFERENCES "public"."staff_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catering_order_events_order_idx" ON "catering_order_events" USING btree ("order_id","created_at");