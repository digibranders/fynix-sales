ALTER TABLE "leads" ADD COLUMN "main_category" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_leads_main_category" ON "leads" USING btree ("main_category");
