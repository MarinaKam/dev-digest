CREATE TABLE "ci_run_metadata" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"run_id" uuid,
	"installation_id" uuid,
	"repository_id" text NOT NULL,
	"repo" text NOT NULL,
	"actions_run_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"reviewed_sha" text NOT NULL,
	"pr_number" integer NOT NULL,
	"actions_job_url" text NOT NULL,
	"agent_name" text NOT NULL,
	"workflow_version" text NOT NULL,
	"ci_fail_on" text NOT NULL,
	"fingerprint" text NOT NULL,
	CONSTRAINT "ci_run_metadata_run_id_unique" UNIQUE("run_id")
);
--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "repository_id" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "workflow_version" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "pr_number" integer;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "ci_fail_on" text DEFAULT 'critical' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_run_metadata" ADD CONSTRAINT "ci_run_metadata_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ci_run_metadata" ADD CONSTRAINT "ci_run_metadata_run_id_agent_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ci_run_metadata" ADD CONSTRAINT "ci_run_metadata_installation_id_ci_installations_id_fk" FOREIGN KEY ("installation_id") REFERENCES "public"."ci_installations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ci_run_metadata_execution" ON "ci_run_metadata" USING btree ("workspace_id","repository_id","actions_run_id","attempt");--> statement-breakpoint
CREATE INDEX "ci_run_metadata_installation_id_idx" ON "ci_run_metadata" USING btree ("installation_id");--> statement-breakpoint
ALTER TABLE "ci_installations" ADD CONSTRAINT "ci_installations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ci_installations_workspace_repository" ON "ci_installations" USING btree ("workspace_id","repository_id");