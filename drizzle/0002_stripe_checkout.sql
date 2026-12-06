ALTER TABLE "catering_orders" ADD COLUMN "stripe_checkout_session_id" text;--> statement-breakpoint
ALTER TABLE "catering_orders" ADD COLUMN "payment_hold_expires_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "catering_orders_checkout_session_unique" ON "catering_orders" USING btree ("stripe_checkout_session_id");