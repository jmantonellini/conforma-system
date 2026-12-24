CREATE TABLE "insumo_proveedores" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"insumo_id" integer NOT NULL,
	"proveedor_id" integer NOT NULL,
	"codigo_proveedor" text,
	"presentacion_id" integer,
	"ultimo_precio" numeric(14, 4),
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"ultima_compra" timestamp with time zone,
	"preferido" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "insumo_proveedores_precio_valido" CHECK ("insumo_proveedores"."ultimo_precio" >= 0)
);
--> statement-breakpoint
ALTER TABLE "insumo_proveedores" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "insumo_proveedores" ADD CONSTRAINT "insumo_proveedores_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insumo_proveedores" ADD CONSTRAINT "insumo_proveedores_insumo_id_insumos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."insumos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insumo_proveedores" ADD CONSTRAINT "insumo_proveedores_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insumo_proveedores" ADD CONSTRAINT "insumo_proveedores_presentacion_id_insumo_presentaciones_id_fk" FOREIGN KEY ("presentacion_id") REFERENCES "public"."insumo_presentaciones"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_insumo_proveedores_unico" ON "insumo_proveedores" USING btree ("empresa_id","insumo_id","proveedor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_insumo_proveedores_preferido" ON "insumo_proveedores" USING btree ("insumo_id") WHERE "insumo_proveedores"."preferido";--> statement-breakpoint
CREATE INDEX "idx_insumo_proveedores_proveedor" ON "insumo_proveedores" USING btree ("proveedor_id");--> statement-breakpoint
CREATE INDEX "idx_insumo_proveedores_presentacion" ON "insumo_proveedores" USING btree ("presentacion_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "insumo_proveedores" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
INSERT INTO "insumo_proveedores" ("empresa_id", "insumo_id", "proveedor_id", "preferido")
SELECT "empresa_id", "id", "proveedor_id", true FROM "insumos" WHERE "proveedor_id" IS NOT NULL;
