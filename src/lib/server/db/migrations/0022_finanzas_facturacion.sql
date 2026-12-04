CREATE TABLE "factura_lineas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"factura_id" integer NOT NULL,
	"orden" integer NOT NULL,
	"descripcion" text NOT NULL,
	"cantidad" numeric(14, 4) NOT NULL,
	"precio_unitario" numeric(14, 4) NOT NULL,
	"alicuota" text DEFAULT '21' NOT NULL,
	"importe" numeric(14, 2) NOT NULL,
	"linea_pedido_id" integer,
	CONSTRAINT "factura_lineas_cantidad_positiva" CHECK ("factura_lineas"."cantidad" > 0)
);
--> statement-breakpoint
ALTER TABLE "factura_lineas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "facturas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"tipo" text NOT NULL,
	"punto_venta" integer NOT NULL,
	"numero" integer,
	"fecha" timestamp with time zone NOT NULL,
	"concepto" integer DEFAULT 3 NOT NULL,
	"fecha_servicio_desde" timestamp with time zone,
	"fecha_servicio_hasta" timestamp with time zone,
	"fecha_vencimiento_pago" timestamp with time zone,
	"contacto_id" integer NOT NULL,
	"pedido_id" integer,
	"factura_asociada_id" integer,
	"receptor_razon_social" text NOT NULL,
	"receptor_documento_tipo" integer NOT NULL,
	"receptor_documento" text NOT NULL,
	"receptor_condicion_iva" text NOT NULL,
	"receptor_domicilio" text,
	"condicion_venta" text DEFAULT 'cuenta_corriente' NOT NULL,
	"precios_con_iva" boolean DEFAULT true NOT NULL,
	"cotizacion_usd" numeric(14, 4),
	"neto_gravado" numeric(14, 2) DEFAULT 0 NOT NULL,
	"iva" numeric(14, 2) DEFAULT 0 NOT NULL,
	"no_gravado" numeric(14, 2) DEFAULT 0 NOT NULL,
	"exento" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"observaciones" text,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"cae" text,
	"cae_vencimiento" timestamp with time zone,
	"mensaje_arca" text,
	"simulada" boolean DEFAULT false NOT NULL,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "facturas_total_positivo" CHECK ("facturas"."total" > 0),
	CONSTRAINT "facturas_autorizada_con_cae" CHECK ("facturas"."estado" <> 'autorizada' OR ("facturas"."cae" IS NOT NULL AND "facturas"."numero" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "facturas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "ingresos_brutos" text;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "inicio_actividades" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "punto_venta_fe" integer;--> statement-breakpoint
ALTER TABLE "contactos" ADD COLUMN "condicion_iva" text;--> statement-breakpoint
ALTER TABLE "factura_lineas" ADD CONSTRAINT "factura_lineas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factura_lineas" ADD CONSTRAINT "factura_lineas_factura_id_facturas_id_fk" FOREIGN KEY ("factura_id") REFERENCES "public"."facturas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factura_lineas" ADD CONSTRAINT "factura_lineas_linea_pedido_id_lineas_pedido_id_fk" FOREIGN KEY ("linea_pedido_id") REFERENCES "public"."lineas_pedido"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_contacto_id_contactos_id_fk" FOREIGN KEY ("contacto_id") REFERENCES "public"."contactos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_factura_asociada_id_facturas_id_fk" FOREIGN KEY ("factura_asociada_id") REFERENCES "public"."facturas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_factura_lineas_factura" ON "factura_lineas" USING btree ("factura_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_facturas_numero" ON "facturas" USING btree ("empresa_id","tipo","punto_venta","numero");--> statement-breakpoint
CREATE INDEX "idx_facturas_contacto" ON "facturas" USING btree ("contacto_id","fecha");--> statement-breakpoint
CREATE INDEX "idx_facturas_pedido" ON "facturas" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "idx_facturas_asociada" ON "facturas" USING btree ("factura_asociada_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "factura_lineas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "facturas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
UPDATE "empresas" SET "punto_venta_fe" = 5 WHERE regexp_replace(coalesce("cuit", ''), '\D', '', 'g') = '30707334041' AND "punto_venta_fe" IS NULL;
