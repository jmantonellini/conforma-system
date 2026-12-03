CREATE TABLE "cheques" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"tipo" text DEFAULT 'tercero' NOT NULL,
	"electronico" boolean DEFAULT false NOT NULL,
	"banco" text NOT NULL,
	"numero" text NOT NULL,
	"librador" text,
	"cuit_librador" text,
	"fecha_emision" timestamp with time zone,
	"fecha_pago" timestamp with time zone NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"estado" text DEFAULT 'en_cartera' NOT NULL,
	"fecha_estado" timestamp with time zone,
	"contacto_id" integer,
	"recibo_id" integer,
	"cuenta_id" integer,
	"observaciones" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "cheques_importe_positivo" CHECK ("cheques"."importe" > 0)
);
--> statement-breakpoint
ALTER TABLE "cheques" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cuentas_fondos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"nombre" text NOT NULL,
	"tipo" text NOT NULL,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"banco" text,
	"numero" text,
	"cbu" text,
	"alias" text,
	"activa" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "cuentas_fondos_moneda_valida" CHECK ("cuentas_fondos"."moneda" IN ('USD', 'ARS'))
);
--> statement-breakpoint
ALTER TABLE "cuentas_fondos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "movimientos_fondos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"cuenta_id" integer NOT NULL,
	"fecha" timestamp with time zone NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	"tipo" text NOT NULL,
	"descripcion" text,
	"recibo_id" integer,
	"cheque_id" integer,
	"contrapartida_id" integer,
	"conciliado" boolean DEFAULT false NOT NULL,
	"fecha_conciliacion" timestamp with time zone,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "movimientos_fondos_importe_no_cero" CHECK ("movimientos_fondos"."importe" <> 0)
);
--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recibo_medios" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"recibo_id" integer NOT NULL,
	"tipo" text NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	"cuenta_id" integer,
	"cheque_id" integer,
	"impuesto" text,
	"certificado" text,
	"detalle" text,
	CONSTRAINT "recibo_medios_importe_positivo" CHECK ("recibo_medios"."importe" > 0)
);
--> statement-breakpoint
ALTER TABLE "recibo_medios" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recibos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"numero" integer NOT NULL,
	"contacto_id" integer NOT NULL,
	"fecha" timestamp with time zone NOT NULL,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"tipo_cambio" numeric(14, 4),
	"total" numeric(14, 2) NOT NULL,
	"comprobante_externo" text,
	"observaciones" text,
	"anulado" boolean DEFAULT false NOT NULL,
	"motivo_anulacion" text,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "recibos_total_positivo" CHECK ("recibos"."total" > 0),
	CONSTRAINT "recibos_moneda_valida" CHECK ("recibos"."moneda" IN ('USD', 'ARS'))
);
--> statement-breakpoint
ALTER TABLE "recibos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pagos" ADD COLUMN "recibo_id" integer;--> statement-breakpoint
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_contacto_id_contactos_id_fk" FOREIGN KEY ("contacto_id") REFERENCES "public"."contactos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_recibo_id_recibos_id_fk" FOREIGN KEY ("recibo_id") REFERENCES "public"."recibos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_cuenta_id_cuentas_fondos_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas_fondos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuentas_fondos" ADD CONSTRAINT "cuentas_fondos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_cuenta_id_cuentas_fondos_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas_fondos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_recibo_id_recibos_id_fk" FOREIGN KEY ("recibo_id") REFERENCES "public"."recibos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_cheque_id_cheques_id_fk" FOREIGN KEY ("cheque_id") REFERENCES "public"."cheques"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibo_medios" ADD CONSTRAINT "recibo_medios_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibo_medios" ADD CONSTRAINT "recibo_medios_recibo_id_recibos_id_fk" FOREIGN KEY ("recibo_id") REFERENCES "public"."recibos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibo_medios" ADD CONSTRAINT "recibo_medios_cuenta_id_cuentas_fondos_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas_fondos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibo_medios" ADD CONSTRAINT "recibo_medios_cheque_id_cheques_id_fk" FOREIGN KEY ("cheque_id") REFERENCES "public"."cheques"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibos" ADD CONSTRAINT "recibos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibos" ADD CONSTRAINT "recibos_contacto_id_contactos_id_fk" FOREIGN KEY ("contacto_id") REFERENCES "public"."contactos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recibos" ADD CONSTRAINT "recibos_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_cheques_estado" ON "cheques" USING btree ("estado","fecha_pago");--> statement-breakpoint
CREATE INDEX "idx_cheques_recibo" ON "cheques" USING btree ("recibo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_cuentas_fondos_nombre" ON "cuentas_fondos" USING btree ("empresa_id","nombre");--> statement-breakpoint
CREATE INDEX "idx_movimientos_fondos_cuenta" ON "movimientos_fondos" USING btree ("cuenta_id","fecha");--> statement-breakpoint
CREATE INDEX "idx_movimientos_fondos_recibo" ON "movimientos_fondos" USING btree ("recibo_id");--> statement-breakpoint
CREATE INDEX "idx_movimientos_fondos_cheque" ON "movimientos_fondos" USING btree ("cheque_id");--> statement-breakpoint
CREATE INDEX "idx_recibo_medios_recibo" ON "recibo_medios" USING btree ("recibo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_recibos_numero" ON "recibos" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "idx_recibos_contacto" ON "recibos" USING btree ("contacto_id");--> statement-breakpoint
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_recibo_id_recibos_id_fk" FOREIGN KEY ("recibo_id") REFERENCES "public"."recibos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_pagos_recibo" ON "pagos" USING btree ("recibo_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "cheques" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "cuentas_fondos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "movimientos_fondos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "recibo_medios" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "recibos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
INSERT INTO "permisos" ("accion", "modulo")
SELECT d."accion", 'finanzas'
FROM (VALUES ('view'), ('create'), ('edit'), ('delete')) AS d("accion")
WHERE NOT EXISTS (SELECT 1 FROM "permisos" p WHERE p."modulo" = 'finanzas' AND p."accion" = d."accion");
