ALTER TABLE "skills" ADD COLUMN "context_paths" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "context_paths" text[] DEFAULT '{}'::text[] NOT NULL;