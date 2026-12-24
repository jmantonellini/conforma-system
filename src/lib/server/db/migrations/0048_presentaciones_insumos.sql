CREATE TABLE "insumo_presentaciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"insumo_id" integer NOT NULL,
	"nombre" text NOT NULL,
	"factor" numeric(14, 4) NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "insumo_presentaciones_factor_positivo" CHECK ("insumo_presentaciones"."factor" > 0)
);
--> statement-breakpoint
ALTER TABLE "insumo_presentaciones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD COLUMN "presentacion_id" integer;--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD COLUMN "factor" numeric(14, 4) DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "insumo_presentaciones" ADD CONSTRAINT "insumo_presentaciones_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insumo_presentaciones" ADD CONSTRAINT "insumo_presentaciones_insumo_id_insumos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."insumos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_insumo_presentaciones_nombre" ON "insumo_presentaciones" USING btree ("empresa_id","insumo_id","nombre");--> statement-breakpoint
CREATE INDEX "idx_insumo_presentaciones_insumo" ON "insumo_presentaciones" USING btree ("insumo_id");--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD CONSTRAINT "orden_compra_lineas_presentacion_id_insumo_presentaciones_id_fk" FOREIGN KEY ("presentacion_id") REFERENCES "public"."insumo_presentaciones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_orden_compra_lineas_presentacion" ON "orden_compra_lineas" USING btree ("presentacion_id");--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD CONSTRAINT "orden_compra_lineas_factor_positivo" CHECK ("orden_compra_lineas"."factor" > 0);--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "insumo_presentaciones" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));