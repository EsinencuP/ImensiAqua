CREATE TYPE "public"."assignment_kind" AS ENUM('primary', 'backup', 'member');--> statement-breakpoint
CREATE TYPE "public"."cycle_status" AS ENUM('planned', 'open', 'closed', 'archived', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."locale" AS ENUM('ru', 'ro');--> statement-breakpoint
CREATE TYPE "public"."response_source" AS ENUM('mini_app', 'admin', 'recurring');--> statement-breakpoint
CREATE TYPE "public"."response_status" AS ENUM('submitted', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('employee', 'admin');--> statement-breakpoint
CREATE TABLE "cycle_rooms" (
	"cycle_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"excluded_reason" text,
	CONSTRAINT "cycle_rooms_cycle_id_room_id_pk" PRIMARY KEY("cycle_id","room_id")
);
--> statement-breakpoint
CREATE TABLE "cycles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "cycle_status" DEFAULT 'planned' NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"delivery_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycles_closes_after_opens" CHECK ("cycles"."closes_at" > "cycles"."opens_at")
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telegram_id" bigint NOT NULL,
	"display_name" text NOT NULL,
	"role" "role" DEFAULT 'employee' NOT NULL,
	"locale" "locale" DEFAULT 'ru' NOT NULL,
	"preferred_room_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employees_telegram_id_unique" UNIQUE("telegram_id")
);
--> statement-breakpoint
CREATE TABLE "office_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"max_water" integer DEFAULT 20 NOT NULL,
	"max_empties" integer DEFAULT 40 NOT NULL,
	CONSTRAINT "office_settings_single_row" CHECK ("office_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "response_versions" (
	"response_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" "response_status" NOT NULL,
	"water" integer NOT NULL,
	"empties" integer NOT NULL,
	"changed_by" uuid NOT NULL,
	"source" "response_source" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "response_versions_response_id_version_pk" PRIMARY KEY("response_id","version")
);
--> statement-breakpoint
CREATE TABLE "responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cycle_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"status" "response_status" NOT NULL,
	"water" integer NOT NULL,
	"empties" integer NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid NOT NULL,
	"source" "response_source" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "responses_non_negative" CHECK ("responses"."water" >= 0 and "responses"."empties" >= 0)
);
--> statement-breakpoint
CREATE TABLE "room_assignments" (
	"employee_id" uuid NOT NULL,
	"room_id" uuid NOT NULL,
	"kind" "assignment_kind" DEFAULT 'member' NOT NULL,
	CONSTRAINT "room_assignments_employee_id_room_id_pk" PRIMARY KEY("employee_id","room_id")
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"floor" text,
	"department" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_number_unique" UNIQUE("number")
);
--> statement-breakpoint
ALTER TABLE "cycle_rooms" ADD CONSTRAINT "cycle_rooms_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_rooms" ADD CONSTRAINT "cycle_rooms_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_preferred_room_id_rooms_id_fk" FOREIGN KEY ("preferred_room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "response_versions" ADD CONSTRAINT "response_versions_response_id_responses_id_fk" FOREIGN KEY ("response_id") REFERENCES "public"."responses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "response_versions" ADD CONSTRAINT "response_versions_changed_by_employees_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_updated_by_employees_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_cycle_id_room_id_cycle_rooms_cycle_id_room_id_fk" FOREIGN KEY ("cycle_id","room_id") REFERENCES "public"."cycle_rooms"("cycle_id","room_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_assignments" ADD CONSTRAINT "room_assignments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_assignments" ADD CONSTRAINT "room_assignments_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cycles_single_open" ON "cycles" USING btree ("status") WHERE "cycles"."status" = 'open';--> statement-breakpoint
CREATE INDEX "cycles_opens_at_idx" ON "cycles" USING btree ("opens_at");--> statement-breakpoint
CREATE UNIQUE INDEX "responses_cycle_room" ON "responses" USING btree ("cycle_id","room_id");--> statement-breakpoint
CREATE INDEX "responses_room_idx" ON "responses" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "room_assignments_room_idx" ON "room_assignments" USING btree ("room_id");--> statement-breakpoint
CREATE UNIQUE INDEX "room_assignments_one_primary" ON "room_assignments" USING btree ("room_id") WHERE "room_assignments"."kind" = 'primary';