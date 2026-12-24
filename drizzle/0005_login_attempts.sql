CREATE TABLE "login_attempts" (
	"client" text PRIMARY KEY NOT NULL,
	"attempts" integer NOT NULL,
	"window_at" timestamp with time zone NOT NULL
);
