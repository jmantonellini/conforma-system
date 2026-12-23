ALTER TABLE "adjuntos" ADD COLUMN "miniatura" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "empresas" SET "logo_url" = 'incluido/conforma.png' WHERE "id" = 1 AND "logo_url" IS NULL;