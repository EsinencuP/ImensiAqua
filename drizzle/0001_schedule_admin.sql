CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"entity_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedule_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"weekday" integer NOT NULL,
	"opens_at" text NOT NULL,
	"closes_at" text NOT NULL,
	"reminders" jsonb NOT NULL,
	"delivery_weekday" integer NOT NULL,
	"delivery_time" text,
	"delivery_reminder_at" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "schedule_slots_weekday_unique" UNIQUE("weekday"),
	CONSTRAINT "schedule_slots_weekdays" CHECK ("schedule_slots"."weekday" between 1 and 7 and "schedule_slots"."delivery_weekday" between 1 and 7),
	CONSTRAINT "schedule_slots_closes_after_opens" CHECK ("schedule_slots"."closes_at" > "schedule_slots"."opens_at")
);
--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "order_date" date;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "delivery_time" text;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "delivery_reminder_at" text;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "reminders" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_created_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "cycles" ADD CONSTRAINT "cycles_order_date_unique" UNIQUE("order_date");