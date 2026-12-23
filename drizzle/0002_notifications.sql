CREATE TYPE "public"."notification_status" AS ENUM('sending', 'sent', 'retry', 'failed', 'unknown');--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"cycle_id" uuid,
	"chat_id" bigint NOT NULL,
	"status" "notification_status" NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "bot_connected" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "office_settings" ADD COLUMN "group_chat_id" bigint;--> statement-breakpoint
ALTER TABLE "office_settings" ADD COLUMN "group_title" text;--> statement-breakpoint
ALTER TABLE "office_settings" ADD COLUMN "group_locale" "locale" DEFAULT 'ru' NOT NULL;--> statement-breakpoint
ALTER TABLE "office_settings" ADD COLUMN "bot_username" text;--> statement-breakpoint
ALTER TABLE "office_settings" ADD COLUMN "last_tick_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notifications_cycle_idx" ON "notifications" USING btree ("cycle_id");