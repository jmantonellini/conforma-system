ALTER TABLE "pedidos" ADD COLUMN "envio_retenido_motivo" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "envio_retenido_nota" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "envio_retenido_por" integer;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "envio_retenido_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_envio_retenido_por_usuarios_id_fk" FOREIGN KEY ("envio_retenido_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;