CREATE TABLE "plantilla_insumos_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"plantilla_id" integer NOT NULL,
	"insumo_id" integer NOT NULL,
	"cantidad" numeric(14, 4) DEFAULT 1 NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "plantilla_insumos_items_cantidad_valida" CHECK ("plantilla_insumos_items"."cantidad" > 0)
);
--> statement-breakpoint
ALTER TABLE "plantilla_insumos_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "plantillas_insumos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"nombre" text NOT NULL,
	"descripcion" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "plantillas_insumos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "plantilla_insumos_items" ADD CONSTRAINT "plantilla_insumos_items_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plantilla_insumos_items" ADD CONSTRAINT "plantilla_insumos_items_plantilla_id_plantillas_insumos_id_fk" FOREIGN KEY ("plantilla_id") REFERENCES "public"."plantillas_insumos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plantilla_insumos_items" ADD CONSTRAINT "plantilla_insumos_items_insumo_id_insumos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."insumos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plantillas_insumos" ADD CONSTRAINT "plantillas_insumos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_plantilla_insumos_items_insumo" ON "plantilla_insumos_items" USING btree ("plantilla_id","insumo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_plantillas_insumos_empresa_nombre" ON "plantillas_insumos" USING btree ("empresa_id","nombre");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "plantilla_insumos_items" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "plantillas_insumos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());