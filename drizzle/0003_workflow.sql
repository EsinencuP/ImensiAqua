CREATE TABLE "newcomers" (
	"telegram_id" bigint PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"username" text,
	"locale" "locale" NOT NULL,
	"has_started" boolean DEFAULT false NOT NULL,
	"is_hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" text NOT NULL,
	"created_by" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"is_used" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web_access_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "response_versions" ALTER COLUMN "empties" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "responses" ALTER COLUMN "empties" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "web_access" text;--> statement-breakpoint
ALTER TABLE "cycles" ADD COLUMN "is_delivery_cancelled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "web_access" ADD CONSTRAINT "web_access_created_by_employees_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;