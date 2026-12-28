CREATE TABLE "grupos_reposicion" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"nombre" text NOT NULL,
	"unidad_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "grupos_reposicion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "reglas_reposicion" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"deposito_id" integer NOT NULL,
	"insumo_id" integer,
	"grupo_id" integer,
	"minimo" numeric(14, 4) NOT NULL,
	"maximo" numeric(14, 4) NOT NULL,
	"multiplo" numeric(14, 4) DEFAULT 1 NOT NULL,
	"avisada_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "reglas_reposicion_un_destino" CHECK (num_nonnulls("reglas_reposicion"."insumo_id", "reglas_reposicion"."grupo_id") = 1),
	CONSTRAINT "reglas_reposicion_limites" CHECK ("reglas_reposicion"."minimo" > 0 AND "reglas_reposicion"."maximo" >= "reglas_reposicion"."minimo" AND "reglas_reposicion"."multiplo" > 0)
);
--> statement-breakpoint
ALTER TABLE "reglas_reposicion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "insumos" ADD COLUMN "grupo_reposicion_id" integer;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD COLUMN "deposito_id" integer;--> statement-breakpoint
ALTER TABLE "grupos_reposicion" ADD CONSTRAINT "grupos_reposicion_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupos_reposicion" ADD CONSTRAINT "grupos_reposicion_unidad_id_unidades_medida_id_fk" FOREIGN KEY ("unidad_id") REFERENCES "public"."unidades_medida"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reglas_reposicion" ADD CONSTRAINT "reglas_reposicion_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reglas_reposicion" ADD CONSTRAINT "reglas_reposicion_deposito_id_depositos_id_fk" FOREIGN KEY ("deposito_id") REFERENCES "public"."depositos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reglas_reposicion" ADD CONSTRAINT "reglas_reposicion_insumo_id_insumos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."insumos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reglas_reposicion" ADD CONSTRAINT "reglas_reposicion_grupo_id_grupos_reposicion_id_fk" FOREIGN KEY ("grupo_id") REFERENCES "public"."grupos_reposicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_grupos_reposicion_nombre" ON "grupos_reposicion" USING btree ("empresa_id","nombre");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_reglas_reposicion_insumo" ON "reglas_reposicion" USING btree ("insumo_id","deposito_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_reglas_reposicion_grupo" ON "reglas_reposicion" USING btree ("grupo_id","deposito_id");--> statement-breakpoint
CREATE INDEX "idx_reglas_reposicion_deposito" ON "reglas_reposicion" USING btree ("deposito_id");--> statement-breakpoint
ALTER TABLE "insumos" ADD CONSTRAINT "insumos_grupo_reposicion_id_grupos_reposicion_id_fk" FOREIGN KEY ("grupo_reposicion_id") REFERENCES "public"."grupos_reposicion"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_deposito_id_depositos_id_fk" FOREIGN KEY ("deposito_id") REFERENCES "public"."depositos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_insumos_grupo_reposicion" ON "insumos" USING btree ("grupo_reposicion_id");--> statement-breakpoint
CREATE INDEX "idx_ordenes_compra_deposito" ON "ordenes_compra" USING btree ("deposito_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "grupos_reposicion" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "reglas_reposicion" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));