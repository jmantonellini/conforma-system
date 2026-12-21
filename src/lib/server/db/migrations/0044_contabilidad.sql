CREATE TABLE "comprobante_compra_cuentas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"comprobante_id" integer NOT NULL,
	"cuenta_contable_id" integer NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	CONSTRAINT "comprobante_compra_cuentas_importe_positivo" CHECK ("comprobante_compra_cuentas"."importe" > 0)
);
--> statement-breakpoint
ALTER TABLE "comprobante_compra_cuentas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cuentas_automaticas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"rol" text NOT NULL,
	"cuenta_contable_id" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cuentas_automaticas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cuentas_contables" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"codigo" text NOT NULL,
	"nombre" text NOT NULL,
	"tipo" text NOT NULL,
	"padre_id" integer,
	"orden" text DEFAULT '' NOT NULL,
	"imputable" boolean DEFAULT true NOT NULL,
	"categoria" text,
	"activa" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "cuentas_contables" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cuentas_fondos" ADD COLUMN "cuenta_contable_id" integer;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD COLUMN "cuenta_contable_id" integer;--> statement-breakpoint
ALTER TABLE "comprobante_compra_cuentas" ADD CONSTRAINT "comprobante_compra_cuentas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobante_compra_cuentas" ADD CONSTRAINT "comprobante_compra_cuentas_comprobante_id_comprobantes_compra_id_fk" FOREIGN KEY ("comprobante_id") REFERENCES "public"."comprobantes_compra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobante_compra_cuentas" ADD CONSTRAINT "comprobante_compra_cuentas_cuenta_contable_id_cuentas_contables_id_fk" FOREIGN KEY ("cuenta_contable_id") REFERENCES "public"."cuentas_contables"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuentas_automaticas" ADD CONSTRAINT "cuentas_automaticas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuentas_automaticas" ADD CONSTRAINT "cuentas_automaticas_cuenta_contable_id_cuentas_contables_id_fk" FOREIGN KEY ("cuenta_contable_id") REFERENCES "public"."cuentas_contables"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuentas_contables" ADD CONSTRAINT "cuentas_contables_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuentas_contables" ADD CONSTRAINT "cuentas_contables_padre_id_cuentas_contables_id_fk" FOREIGN KEY ("padre_id") REFERENCES "public"."cuentas_contables"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_comprobante_compra_cuentas_unica" ON "comprobante_compra_cuentas" USING btree ("comprobante_id","cuenta_contable_id");--> statement-breakpoint
CREATE INDEX "idx_comprobante_compra_cuentas_cuenta" ON "comprobante_compra_cuentas" USING btree ("cuenta_contable_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_cuentas_automaticas_rol" ON "cuentas_automaticas" USING btree ("empresa_id","rol");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_cuentas_contables_codigo" ON "cuentas_contables" USING btree ("empresa_id","codigo");--> statement-breakpoint
CREATE INDEX "idx_cuentas_contables_padre" ON "cuentas_contables" USING btree ("padre_id");--> statement-breakpoint
ALTER TABLE "cuentas_fondos" ADD CONSTRAINT "cuentas_fondos_cuenta_contable_id_cuentas_contables_id_fk" FOREIGN KEY ("cuenta_contable_id") REFERENCES "public"."cuentas_contables"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_cuenta_contable_id_cuentas_contables_id_fk" FOREIGN KEY ("cuenta_contable_id") REFERENCES "public"."cuentas_contables"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "comprobante_compra_cuentas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "cuentas_automaticas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "cuentas_contables" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());