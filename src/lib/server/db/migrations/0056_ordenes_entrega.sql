CREATE TABLE "orden_entrega_lineas" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"orden_entrega_id" integer NOT NULL,
	"posicion" integer NOT NULL,
	"insumo_id" integer NOT NULL,
	"insumo_pedido_id" integer,
	"presentacion_id" integer,
	"factor" numeric(14, 4) DEFAULT 1 NOT NULL,
	"unidad" text NOT NULL,
	"cantidad" numeric(14, 4) NOT NULL,
	"cantidad_preparada" numeric(14, 4),
	"cantidad_entregada" numeric(14, 4),
	CONSTRAINT "orden_entrega_lineas_cantidades" CHECK ("orden_entrega_lineas"."factor" > 0 AND "orden_entrega_lineas"."cantidad" > 0 AND "orden_entrega_lineas"."cantidad_preparada" >= 0 AND "orden_entrega_lineas"."cantidad_entregada" >= 0 AND "orden_entrega_lineas"."cantidad_entregada" <= "orden_entrega_lineas"."cantidad_preparada")
);
--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ordenes_entrega" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"numero" integer NOT NULL,
	"lugar_id" integer NOT NULL,
	"deposito_id" integer NOT NULL,
	"supervisor_id" integer,
	"estado" text DEFAULT 'por_preparar' NOT NULL,
	"fecha" timestamp with time zone DEFAULT now() NOT NULL,
	"fecha_entrega" timestamp with time zone,
	"orden_compra_cliente" text,
	"notas" text,
	"recibio" text,
	"entregada_at" timestamp with time zone,
	"creada_por" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "ordenes_entrega_entregada" CHECK ("ordenes_entrega"."estado" <> 'entregada' OR ("ordenes_entrega"."entregada_at" IS NOT NULL AND "ordenes_entrega"."recibio" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ADD COLUMN "orden_entrega_id" integer;--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ADD CONSTRAINT "orden_entrega_lineas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ADD CONSTRAINT "orden_entrega_lineas_orden_entrega_id_ordenes_entrega_id_fk" FOREIGN KEY ("orden_entrega_id") REFERENCES "public"."ordenes_entrega"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ADD CONSTRAINT "orden_entrega_lineas_insumo_id_insumos_id_fk" FOREIGN KEY ("insumo_id") REFERENCES "public"."insumos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ADD CONSTRAINT "orden_entrega_lineas_insumo_pedido_id_insumos_id_fk" FOREIGN KEY ("insumo_pedido_id") REFERENCES "public"."insumos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orden_entrega_lineas" ADD CONSTRAINT "orden_entrega_lineas_presentacion_id_insumo_presentaciones_id_fk" FOREIGN KEY ("presentacion_id") REFERENCES "public"."insumo_presentaciones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD CONSTRAINT "ordenes_entrega_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD CONSTRAINT "ordenes_entrega_lugar_id_lugares_id_fk" FOREIGN KEY ("lugar_id") REFERENCES "public"."lugares"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD CONSTRAINT "ordenes_entrega_deposito_id_depositos_id_fk" FOREIGN KEY ("deposito_id") REFERENCES "public"."depositos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD CONSTRAINT "ordenes_entrega_supervisor_id_usuarios_id_fk" FOREIGN KEY ("supervisor_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ordenes_entrega" ADD CONSTRAINT "ordenes_entrega_creada_por_usuarios_id_fk" FOREIGN KEY ("creada_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_orden_entrega_lineas_orden" ON "orden_entrega_lineas" USING btree ("orden_entrega_id","posicion");--> statement-breakpoint
CREATE INDEX "idx_orden_entrega_lineas_insumo" ON "orden_entrega_lineas" USING btree ("insumo_id");--> statement-breakpoint
CREATE INDEX "idx_orden_entrega_lineas_pedido" ON "orden_entrega_lineas" USING btree ("insumo_pedido_id");--> statement-breakpoint
CREATE INDEX "idx_orden_entrega_lineas_presentacion" ON "orden_entrega_lineas" USING btree ("presentacion_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_ordenes_entrega_numero" ON "ordenes_entrega" USING btree ("empresa_id","numero");--> statement-breakpoint
CREATE INDEX "idx_ordenes_entrega_estado" ON "ordenes_entrega" USING btree ("empresa_id","estado");--> statement-breakpoint
CREATE INDEX "idx_ordenes_entrega_lugar" ON "ordenes_entrega" USING btree ("lugar_id","fecha");--> statement-breakpoint
CREATE INDEX "idx_ordenes_entrega_deposito" ON "ordenes_entrega" USING btree ("deposito_id");--> statement-breakpoint
CREATE INDEX "idx_ordenes_entrega_supervisor" ON "ordenes_entrega" USING btree ("supervisor_id");--> statement-breakpoint
ALTER TABLE "movimientos_insumos" ADD CONSTRAINT "movimientos_insumos_orden_entrega_id_ordenes_entrega_id_fk" FOREIGN KEY ("orden_entrega_id") REFERENCES "public"."ordenes_entrega"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_movimientos_insumos_entrega" ON "movimientos_insumos" USING btree ("orden_entrega_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "orden_entrega_lineas" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "ordenes_entrega" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));