CREATE TABLE "comprobantes_compra" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"proveedor_id" integer NOT NULL,
	"tipo" text NOT NULL,
	"punto_venta" integer,
	"numero" integer,
	"fecha" timestamp with time zone NOT NULL,
	"fecha_vencimiento" timestamp with time zone,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"tipo_cambio" numeric(14, 4),
	"neto_gravado" numeric(14, 2) DEFAULT 0 NOT NULL,
	"iva_21" numeric(14, 2) DEFAULT 0 NOT NULL,
	"iva_105" numeric(14, 2) DEFAULT 0 NOT NULL,
	"iva_27" numeric(14, 2) DEFAULT 0 NOT NULL,
	"no_gravado" numeric(14, 2) DEFAULT 0 NOT NULL,
	"exento" numeric(14, 2) DEFAULT 0 NOT NULL,
	"percepcion_iva" numeric(14, 2) DEFAULT 0 NOT NULL,
	"percepcion_iibb" numeric(14, 2) DEFAULT 0 NOT NULL,
	"otros_impuestos" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"categoria" text DEFAULT 'otros' NOT NULL,
	"descripcion" text,
	"regimen_ganancias" text,
	"anulado" boolean DEFAULT false NOT NULL,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "comprobantes_compra_total_positivo" CHECK ("comprobantes_compra"."total" > 0)
);
--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "orden_pago_imputaciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"orden_pago_id" integer NOT NULL,
	"comprobante_id" integer NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	CONSTRAINT "orden_pago_imputaciones_importe_positivo" CHECK ("orden_pago_imputaciones"."importe" > 0)
);
--> statement-breakpoint
ALTER TABLE "orden_pago_imputaciones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "orden_pago_medios" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"orden_pago_id" integer NOT NULL,
	"tipo" text NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	"cuenta_id" integer,
	"cheque_id" integer,
	"regimen" text,
	"base_imponible" numeric(14, 2),
	"certificado" integer,
	"detalle" text,
	CONSTRAINT "orden_pago_medios_importe_positivo" CHECK ("orden_pago_medios"."importe" > 0)
);
--> statement-breakpoint
ALTER TABLE "orden_pago_medios" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ordenes_pago" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"numero" integer NOT NULL,
	"proveedor_id" integer NOT NULL,
	"fecha" timestamp with time zone NOT NULL,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"base_ganancias" numeric(14, 2) DEFAULT 0 NOT NULL,
	"regimen_ganancias" text,
	"observaciones" text,
	"anulado" boolean DEFAULT false NOT NULL,
	"motivo_anulacion" text,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "ordenes_pago_total_positivo" CHECK ("ordenes_pago"."total" > 0)
);
--> statement-breakpoint
ALTER TABLE "ordenes_pago" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "regimenes_retencion" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"codigo" text NOT NULL,
	"descripcion" text NOT NULL,
	"minimo_no_sujeto" numeric(14, 2) DEFAULT 0 NOT NULL,
	"alicuota_inscripto" numeric(7, 4) DEFAULT 0 NOT NULL,
	"alicuota_no_inscripto" numeric(7, 4) DEFAULT 0 NOT NULL,
	"escala" jsonb,
	"minimo_retencion" numeric(14, 2) DEFAULT 0 NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "regimenes_retencion" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "condicion_iva" text DEFAULT 'responsable_inscripto' NOT NULL;--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "regimen_ganancias" text;--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "excluido_ganancias" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "cbu" text;--> statement-breakpoint
ALTER TABLE "proveedores" ADD COLUMN "alias" text;--> statement-breakpoint
ALTER TABLE "cheques" ADD COLUMN "orden_pago_id" integer;--> statement-breakpoint
ALTER TABLE "cheques" ADD COLUMN "proveedor_id" integer;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD COLUMN "orden_pago_id" integer;--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ADD CONSTRAINT "comprobantes_compra_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ADD CONSTRAINT "comprobantes_compra_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ADD CONSTRAINT "comprobantes_compra_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_imputaciones" ADD CONSTRAINT "orden_pago_imputaciones_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_imputaciones" ADD CONSTRAINT "orden_pago_imputaciones_orden_pago_id_ordenes_pago_id_fk" FOREIGN KEY ("orden_pago_id") REFERENCES "public"."ordenes_pago"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_imputaciones" ADD CONSTRAINT "orden_pago_imputaciones_comprobante_id_comprobantes_compra_id_fk" FOREIGN KEY ("comprobante_id") REFERENCES "public"."comprobantes_compra"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_medios" ADD CONSTRAINT "orden_pago_medios_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_medios" ADD CONSTRAINT "orden_pago_medios_orden_pago_id_ordenes_pago_id_fk" FOREIGN KEY ("orden_pago_id") REFERENCES "public"."ordenes_pago"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_medios" ADD CONSTRAINT "orden_pago_medios_cuenta_id_cuentas_fondos_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas_fondos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_pago_medios" ADD CONSTRAINT "orden_pago_medios_cheque_id_cheques_id_fk" FOREIGN KEY ("cheque_id") REFERENCES "public"."cheques"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_pago" ADD CONSTRAINT "ordenes_pago_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_pago" ADD CONSTRAINT "ordenes_pago_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_pago" ADD CONSTRAINT "ordenes_pago_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regimenes_retencion" ADD CONSTRAINT "regimenes_retencion_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_comprobantes_compra_numero" ON "comprobantes_compra" USING btree ("empresa_id","proveedor_id","tipo","punto_venta","numero");--> statement-breakpoint
CREATE INDEX "idx_comprobantes_compra_proveedor" ON "comprobantes_compra" USING btree ("proveedor_id","fecha");--> statement-breakpoint
CREATE INDEX "idx_orden_pago_imputaciones_orden" ON "orden_pago_imputaciones" USING btree ("orden_pago_id");--> statement-breakpoint
CREATE INDEX "idx_orden_pago_imputaciones_comprobante" ON "orden_pago_imputaciones" USING btree ("comprobante_id");--> statement-breakpoint
CREATE INDEX "idx_orden_pago_medios_orden" ON "orden_pago_medios" USING btree ("orden_pago_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_orden_pago_medios_certificado" ON "orden_pago_medios" USING btree ("empresa_id","certificado");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_ordenes_pago_numero" ON "ordenes_pago" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "idx_ordenes_pago_proveedor" ON "ordenes_pago" USING btree ("proveedor_id","fecha");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_regimenes_retencion_codigo" ON "regimenes_retencion" USING btree ("empresa_id","codigo");--> statement-breakpoint
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_orden_pago_id_ordenes_pago_id_fk" FOREIGN KEY ("orden_pago_id") REFERENCES "public"."ordenes_pago"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques" ADD CONSTRAINT "cheques_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimientos_fondos" ADD CONSTRAINT "movimientos_fondos_orden_pago_id_ordenes_pago_id_fk" FOREIGN KEY ("orden_pago_id") REFERENCES "public"."ordenes_pago"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "comprobantes_compra" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "orden_pago_imputaciones" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "orden_pago_medios" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "ordenes_pago" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "regimenes_retencion" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
INSERT INTO "regimenes_retencion" ("empresa_id", "codigo", "descripcion", "minimo_no_sujeto", "alicuota_inscripto", "alicuota_no_inscripto", "escala", "minimo_retencion")
SELECT e."id", r."codigo", r."descripcion", r."minimo", r."inscripto", r."no_inscripto", r."escala"::jsonb, 240
FROM "empresas" e
CROSS JOIN (VALUES
	('78', 'Enajenación de bienes muebles y bienes de cambio', 224000, 2, 10, NULL),
	('94', 'Locaciones de obra y/o servicios', 67170, 2, 28, NULL),
	('31', 'Alquileres de inmuebles urbanos', 11200, 6, 28, NULL),
	('116', 'Honorarios profesionales', 160000, 0, 28, '[{"desde":0,"hasta":8000,"fijo":0,"porcentaje":5},{"desde":8000,"hasta":16000,"fijo":400,"porcentaje":9},{"desde":16000,"hasta":24000,"fijo":1120,"porcentaje":12},{"desde":24000,"hasta":32000,"fijo":2080,"porcentaje":15},{"desde":32000,"hasta":48000,"fijo":3280,"porcentaje":19},{"desde":48000,"hasta":64000,"fijo":6320,"porcentaje":23},{"desde":64000,"hasta":96000,"fijo":10000,"porcentaje":27},{"desde":96000,"hasta":null,"fijo":18640,"porcentaje":31}]')
) AS r("codigo", "descripcion", "minimo", "inscripto", "no_inscripto", "escala")
ON CONFLICT DO NOTHING;
