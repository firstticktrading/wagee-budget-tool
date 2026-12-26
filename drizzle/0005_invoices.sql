ALTER TABLE "cafes" ADD COLUMN "invoice_payment_details" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "parties" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_lines_order_unique" ON "invoice_lines" USING btree ("catering_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_lines_charge_unique" ON "invoice_lines" USING btree ("account_charge_id");