ALTER TABLE "empresas" ADD COLUMN "subdominio" text;--> statement-breakpoint
ALTER TABLE "empresas" ADD CONSTRAINT "empresas_subdominio_unique" UNIQUE("subdominio");--> statement-breakpoint
UPDATE "empresas" SET "subdominio" = 'conforma' WHERE "id" = 1 AND "subdominio" IS NULL;
