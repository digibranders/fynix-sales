ALTER TABLE "leads" ADD COLUMN "state_name" text;--> statement-breakpoint
CREATE INDEX "idx_leads_state_name" ON "leads" USING btree ("state_name");--> statement-breakpoint
CREATE INDEX "idx_leads_name_order" ON "leads" USING btree (lower("name"),"id");
