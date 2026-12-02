ALTER TABLE "unidades_fabricacion" ADD COLUMN "linea_pedido_id" integer;--> statement-breakpoint
ALTER TABLE "unidades_fabricacion" ADD CONSTRAINT "unidades_fabricacion_linea_pedido_id_lineas_pedido_id_fk" FOREIGN KEY ("linea_pedido_id") REFERENCES "public"."lineas_pedido"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_unidades_linea_pedido" ON "unidades_fabricacion" USING btree ("linea_pedido_id");--> statement-breakpoint
UPDATE "unidades_fabricacion" u SET "linea_pedido_id" = o."linea_pedido_id"
FROM "ordenes_fabricacion" o
WHERE o."id" = u."orden_fabricacion_id" AND o."linea_pedido_id" IS NOT NULL AND u."linea_pedido_id" IS NULL;
