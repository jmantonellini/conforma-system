CREATE TABLE "depositos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"codigo" text NOT NULL,
	"nombre" text NOT NULL,
	"direccion" text,
	"predeterminado" boolean DEFAULT false NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "depositos_predeterminado_activo" CHECK (NOT "depositos"."predeterminado" OR "depositos"."activo")
);
--> statement-breakpoint
ALTER TABLE "depositos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "empresas" ALTER COLUMN "modulos" SET DEFAULT '{"cotizaciones","pedidos","fabricacion","envios","productos","autopartes","insumos","compras","stock","reportes","finanzas"}';--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ADD COLUMN "deposito_id" integer;--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ADD COLUMN "transferencia_id" uuid;--> statement-breakpoint
ALTER TABLE "depositos" ADD CONSTRAINT "depositos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_depositos_empresa_codigo" ON "depositos" USING btree ("empresa_id","codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_depositos_empresa_nombre" ON "depositos" USING btree ("empresa_id","nombre");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_depositos_predeterminado" ON "depositos" USING btree ("empresa_id") WHERE "depositos"."predeterminado";--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ADD CONSTRAINT "movimientos_insumos_deposito_id_depositos_id_fk" FOREIGN KEY ("deposito_id") REFERENCES "public"."depositos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_movimientos_insumos_insumo_deposito" ON "movimientos_insumos" USING btree ("insumo_id","deposito_id");--> statement-breakpoint
CREATE INDEX "idx_movimientos_insumos_transferencia" ON "movimientos_insumos" USING btree ("transferencia_id");--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ADD CONSTRAINT "movimientos_insumos_transferencia_valida" CHECK (("movimientos_insumos"."tipo" IN ('transferencia_entrada', 'transferencia_salida')) = ("movimientos_insumos"."transferencia_id" IS NOT NULL));--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "depositos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
INSERT INTO "depositos" ("empresa_id", "codigo", "nombre", "predeterminado") SELECT "id", 'CENTRAL', 'Depósito central', true FROM "empresas";--> statement-breakpoint
UPDATE "movimientos_insumos" m SET "deposito_id" = d."id" FROM "depositos" d WHERE d."empresa_id" = m."empresa_id" AND d."predeterminado";--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ALTER COLUMN "deposito_id" SET NOT NULL;--> statement-breakpoint
UPDATE "empresas" SET "modulos" = array_append("modulos", 'autopartes') WHERE 'productos' = ANY("modulos") AND NOT ('autopartes' = ANY("modulos"));
