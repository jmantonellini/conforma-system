ALTER TABLE "adjuntos" DROP CONSTRAINT "adjuntos_un_solo_propietario";--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD COLUMN "entregada_por" integer;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD COLUMN "entrega_clave" uuid;--> statement-breakpoint
ALTER TABLE "adjuntos" ADD COLUMN "orden_entrega_id" integer;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD CONSTRAINT "ordenes_entrega_entregada_por_usuarios_id_fk" FOREIGN KEY ("entregada_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjuntos" ADD CONSTRAINT "adjuntos_orden_entrega_id_ordenes_entrega_id_fk" FOREIGN KEY ("orden_entrega_id") REFERENCES "public"."ordenes_entrega"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_adjuntos_owner_entrega" ON "adjuntos" USING btree ("orden_entrega_id");--> statement-breakpoint
ALTER TABLE "adjuntos" ADD CONSTRAINT "adjuntos_un_solo_propietario" CHECK (num_nonnulls(cotizacion_id, pedido_id, orden_fabricacion_id, producto_id, unidad_fabricacion_id, orden_entrega_id) = 1);