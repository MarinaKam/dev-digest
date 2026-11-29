ALTER TABLE "repos" ADD COLUMN "sync_problem" text;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "sync_problem_at" timestamp with time zone;