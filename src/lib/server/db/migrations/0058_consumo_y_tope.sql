ALTER TABLE "lugares" ADD COLUMN "tope_mensual" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ADD COLUMN "costo_unitario" numeric(14, 4);--> statement-breakpoint
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_tope_mensual" CHECK ("lugares"."tope_mensual" > 0);