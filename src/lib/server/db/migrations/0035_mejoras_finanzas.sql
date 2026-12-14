DROP INDEX "idx_comprobantes_compra_numero";--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "plazo_pago_dias" integer;--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "categoria_gasto" text;--> statement-breakpoint
ALTER TABLE "cheques" ADD COLUMN "reemplaza_a_id" integer;--> statement-breakpoint
ALTER TABLE "recibos" ADD COLUMN "ajuste" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_comprobantes_compra_numero" ON "comprobantes_compra" USING btree ("empresa_id","proveedor_id","tipo","punto_venta","numero") WHERE not "comprobantes_compra"."anulado";--> statement-breakpoint
UPDATE "comprobantes_compra" SET "fecha_vencimiento" = NULL WHERE "origen_externo" LIKE 'manager:%' AND "fecha_vencimiento"::date = "fecha"::date;
