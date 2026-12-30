CREATE TABLE "sedes" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"nombre" text NOT NULL,
	"direccion" text,
	"punto_venta" integer,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "sedes_punto_venta_valido" CHECK ("sedes"."punto_venta" between 1 and 99998)
);
--> statement-breakpoint
ALTER TABLE "sedes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "sede_id" integer;--> statement-breakpoint
ALTER TABLE "depositos" ADD COLUMN "sede_id" integer;--> statement-breakpoint
ALTER TABLE "sedes" ADD CONSTRAINT "sedes_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sedes_empresa_nombre" ON "sedes" USING btree ("empresa_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sedes_empresa_punto_venta" ON "sedes" USING btree ("empresa_id","punto_venta");--> statement-breakpoint
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_sede_id_sedes_id_fk" FOREIGN KEY ("sede_id") REFERENCES "public"."sedes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "depositos" ADD CONSTRAINT "depositos_sede_id_sedes_id_fk" FOREIGN KEY ("sede_id") REFERENCES "public"."sedes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "sedes" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));