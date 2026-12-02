ALTER TABLE "leads" ADD COLUMN "invalid_phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "invalid_personal" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "invalid_emails" text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "phone_invalid_at" bigint;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "phone_invalid_by" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "email_invalid_at" bigint;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "email_invalid_by" text;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_phone_invalid_by_users_id_fk" FOREIGN KEY ("phone_invalid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_email_invalid_by_users_id_fk" FOREIGN KEY ("email_invalid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
