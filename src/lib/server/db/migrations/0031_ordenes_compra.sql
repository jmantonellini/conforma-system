CREATE TABLE "orden_compra_lineas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"orden_compra_id" integer NOT NULL,
	"posicion" integer NOT NULL,
	"insumo_id" integer,
	"descripcion" text NOT NULL,
	"codigo_proveedor" text,
	"unidad" text,
	"cantidad" numeric(14, 4) NOT NULL,
	"precio_unitario" numeric(14, 4) DEFAULT 0 NOT NULL,
	"cantidad_recibida" numeric(14, 4) DEFAULT 0 NOT NULL,
	CONSTRAINT "orden_compra_lineas_cantidad_positiva" CHECK ("orden_compra_lineas"."cantidad" > 0),
	CONSTRAINT "orden_compra_lineas_recibida_valida" CHECK ("orden_compra_lineas"."cantidad_recibida" >= 0)
);
--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ordenes_compra" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"numero" integer NOT NULL,
	"proveedor_id" integer NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"fecha_entrega" timestamp with time zone,
	"moneda" text DEFAULT 'ARS' NOT NULL,
	"estado" text DEFAULT 'borrador' NOT NULL,
	"total" numeric(14, 2) DEFAULT 0 NOT NULL,
	"condiciones" text,
	"lugar_entrega" text,
	"observaciones" text,
	"pedido_id" integer,
	"creada_por" integer,
	"responsable_id" integer,
	"enviada_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ordenes_compra" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recepcion_compra_lineas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"recepcion_id" integer NOT NULL,
	"linea_id" integer NOT NULL,
	"cantidad" numeric(14, 4) NOT NULL,
	"movimiento_id" integer,
	CONSTRAINT "recepcion_compra_lineas_cantidad_positiva" CHECK ("recepcion_compra_lineas"."cantidad" > 0)
);
--> statement-breakpoint
ALTER TABLE "recepcion_compra_lineas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recepciones_compra" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"orden_compra_id" integer NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"remito" text,
	"observaciones" text,
	"recibio_id" integer,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "recepciones_compra" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ADD COLUMN "orden_compra_id" integer;--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD CONSTRAINT "orden_compra_lineas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD CONSTRAINT "orden_compra_lineas_orden_compra_id_ordenes_compra_id_fk" FOREIGN KEY ("orden_compra_id") REFERENCES "public"."ordenes_compra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_compra_lineas" ADD CONSTRAINT "orden_compra_lineas_insumo_id_insumos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."insumos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_creada_por_usuarios_id_fk" FOREIGN KEY ("creada_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_compra" ADD CONSTRAINT "ordenes_compra_responsable_id_empleados_id_fk" FOREIGN KEY ("responsable_id") REFERENCES "public"."empleados"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepcion_compra_lineas" ADD CONSTRAINT "recepcion_compra_lineas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepcion_compra_lineas" ADD CONSTRAINT "recepcion_compra_lineas_recepcion_id_recepciones_compra_id_fk" FOREIGN KEY ("recepcion_id") REFERENCES "public"."recepciones_compra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepcion_compra_lineas" ADD CONSTRAINT "recepcion_compra_lineas_linea_id_orden_compra_lineas_id_fk" FOREIGN KEY ("linea_id") REFERENCES "public"."orden_compra_lineas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepcion_compra_lineas" ADD CONSTRAINT "recepcion_compra_lineas_movimiento_id_movimientos_insumos_id_fk" FOREIGN KEY ("movimiento_id") REFERENCES "public"."movimientos_insumos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepciones_compra" ADD CONSTRAINT "recepciones_compra_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepciones_compra" ADD CONSTRAINT "recepciones_compra_orden_compra_id_ordenes_compra_id_fk" FOREIGN KEY ("orden_compra_id") REFERENCES "public"."ordenes_compra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepciones_compra" ADD CONSTRAINT "recepciones_compra_recibio_id_empleados_id_fk" FOREIGN KEY ("recibio_id") REFERENCES "public"."empleados"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recepciones_compra" ADD CONSTRAINT "recepciones_compra_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_orden_compra_lineas_orden" ON "orden_compra_lineas" USING btree ("orden_compra_id","posicion");--> statement-breakpoint
CREATE INDEX "idx_orden_compra_lineas_insumo" ON "orden_compra_lineas" USING btree ("insumo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_ordenes_compra_numero" ON "ordenes_compra" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "idx_ordenes_compra_proveedor" ON "ordenes_compra" USING btree ("proveedor_id","fecha");--> statement-breakpoint
CREATE INDEX "idx_ordenes_compra_pedido" ON "ordenes_compra" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "idx_recepcion_compra_lineas_recepcion" ON "recepcion_compra_lineas" USING btree ("recepcion_id");--> statement-breakpoint
CREATE INDEX "idx_recepcion_compra_lineas_linea" ON "recepcion_compra_lineas" USING btree ("linea_id");--> statement-breakpoint
CREATE INDEX "idx_recepciones_compra_orden" ON "recepciones_compra" USING btree ("orden_compra_id");--> statement-breakpoint
ALTER TABLE "comprobantes_compra" ADD CONSTRAINT "comprobantes_compra_orden_compra_id_ordenes_compra_id_fk" FOREIGN KEY ("orden_compra_id") REFERENCES "public"."ordenes_compra"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_comprobantes_compra_orden" ON "comprobantes_compra" USING btree ("orden_compra_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "orden_compra_lineas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "ordenes_compra" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "recepcion_compra_lineas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "recepciones_compra" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
UPDATE "empresas" SET "modulos" = array_append("modulos", 'compras') WHERE NOT ('compras' = ANY("modulos"));
