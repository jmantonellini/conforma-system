ALTER TABLE "empresas" ALTER COLUMN "modulos" SET DEFAULT '{"cotizaciones","pedidos","fabricacion","envios","productos","insumos","compras","stock","reportes","finanzas"}';--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ADD COLUMN "origen_externo" text;--> statement-breakpoint
ALTER TABLE "ordenes_pago" ADD COLUMN "origen_externo" text;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_comprobantes_compra_origen" ON "comprobantes_compra" USING btree ("empresa_id","origen_externo");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_ordenes_pago_origen" ON "ordenes_pago" USING btree ("empresa_id","origen_externo");