CREATE TABLE "envio_lineas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"envio_id" integer NOT NULL,
	"linea_pedido_id" integer NOT NULL,
	"cantidad" integer NOT NULL,
	CONSTRAINT "envio_lineas_cantidad_positiva" CHECK ("envio_lineas"."cantidad" > 0)
);
--> statement-breakpoint
ALTER TABLE "envio_lineas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "envio_lineas" ADD CONSTRAINT "envio_lineas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_lineas" ADD CONSTRAINT "envio_lineas_envio_id_envios_id_fk" FOREIGN KEY ("envio_id") REFERENCES "public"."envios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_lineas" ADD CONSTRAINT "envio_lineas_linea_pedido_id_lineas_pedido_id_fk" FOREIGN KEY ("linea_pedido_id") REFERENCES "public"."lineas_pedido"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_envio_lineas_envio" ON "envio_lineas" USING btree ("envio_id");--> statement-breakpoint
CREATE INDEX "idx_envio_lineas_linea" ON "envio_lineas" USING btree ("linea_pedido_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "envio_lineas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());