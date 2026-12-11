CREATE TABLE "recibo_imputaciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"recibo_id" integer NOT NULL,
	"factura_id" integer NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	CONSTRAINT "recibo_imputaciones_importe_positivo" CHECK ("recibo_imputaciones"."importe" > 0)
);
--> statement-breakpoint
ALTER TABLE "recibo_imputaciones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recibos" ADD COLUMN "origen_externo" text;--> statement-breakpoint
ALTER TABLE "facturas" ADD COLUMN "cobrado_previo" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "facturas" ADD COLUMN "origen_externo" text;--> statement-breakpoint
ALTER TABLE "recibo_imputaciones" ADD CONSTRAINT "recibo_imputaciones_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibo_imputaciones" ADD CONSTRAINT "recibo_imputaciones_recibo_id_recibos_id_fk" FOREIGN KEY ("recibo_id") REFERENCES "public"."recibos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibo_imputaciones" ADD CONSTRAINT "recibo_imputaciones_factura_id_facturas_id_fk" FOREIGN KEY ("factura_id") REFERENCES "public"."facturas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_recibo_imputaciones_recibo" ON "recibo_imputaciones" USING btree ("recibo_id");--> statement-breakpoint
CREATE INDEX "idx_recibo_imputaciones_factura" ON "recibo_imputaciones" USING btree ("factura_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_recibos_origen" ON "recibos" USING btree ("empresa_id","origen_externo");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_facturas_origen" ON "facturas" USING btree ("empresa_id","origen_externo");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "recibo_imputaciones" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());