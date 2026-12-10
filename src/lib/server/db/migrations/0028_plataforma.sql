ALTER TABLE "usuarios" ADD COLUMN "es_plataforma" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "usuarios" SET "es_plataforma" = true WHERE "id" = 1 AND "username" = 'admin';
