CREATE TABLE "departamentos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"nombre" text NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "departamentos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "puestos" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"nombre" text NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "puestos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "adjuntos" DROP CONSTRAINT "adjuntos_un_solo_propietario";--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "legajo" text;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "fecha_nacimiento" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "departamento_id" integer;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "puesto_id" integer;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "jefe_id" integer;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "zona" text;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "horas_semanales" numeric(14, 4);--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "convenio" text;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "categoria" text;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "fecha_baja" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "motivo_baja" text;--> statement-breakpoint
ALTER TABLE "empleados" ADD COLUMN "notas" text;--> statement-breakpoint
ALTER TABLE "adjuntos" ADD COLUMN "empleado_id" integer;--> statement-breakpoint
ALTER TABLE "departamentos" ADD CONSTRAINT "departamentos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puestos" ADD CONSTRAINT "puestos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_departamentos_empresa_nombre" ON "departamentos" USING btree ("empresa_id",lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "idx_puestos_empresa_nombre" ON "puestos" USING btree ("empresa_id",lower("nombre"));--> statement-breakpoint
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_departamento_id_departamentos_id_fk" FOREIGN KEY ("departamento_id") REFERENCES "public"."departamentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_puesto_id_puestos_id_fk" FOREIGN KEY ("puesto_id") REFERENCES "public"."puestos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "empleados" ADD CONSTRAINT "empleados_jefe_id_empleados_id_fk" FOREIGN KEY ("jefe_id") REFERENCES "public"."empleados"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "adjuntos" ADD CONSTRAINT "adjuntos_empleado_id_empleados_id_fk" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleados"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_empleados_empresa_legajo" ON "empleados" USING btree ("empresa_id","legajo");--> statement-breakpoint
CREATE INDEX "idx_adjuntos_owner_empleado" ON "adjuntos" USING btree ("empleado_id");--> statement-breakpoint
ALTER TABLE "adjuntos" ADD CONSTRAINT "adjuntos_un_solo_propietario" CHECK (num_nonnulls(cotizacion_id, pedido_id, orden_fabricacion_id, producto_id, unidad_fabricacion_id, orden_entrega_id, empleado_id) = 1);--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "departamentos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "puestos" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
UPDATE "empleados" SET "fecha_ingreso" = (("fecha_ingreso" AT TIME ZONE 'UTC')::date + time '12:00') AT TIME ZONE 'America/Argentina/Buenos_Aires' WHERE "fecha_ingreso" IS NOT NULL;--> statement-breakpoint
INSERT INTO "permisos" ("accion", "modulo")
SELECT d."accion", 'personal'
FROM (VALUES ('view'), ('create'), ('edit')) AS d("accion")
WHERE NOT EXISTS (
	SELECT 1 FROM "permisos" p WHERE p."modulo" = 'personal' AND p."accion" = d."accion"
);--> statement-breakpoint
INSERT INTO "roles_permisos" ("rol_id", "permiso_id")
SELECT DISTINCT rp."rol_id", nuevo."id"
FROM "roles_permisos" rp
JOIN "permisos" previo ON previo."id" = rp."permiso_id" AND previo."modulo" = 'configuracion'
JOIN "permisos" nuevo ON nuevo."modulo" = 'personal'
	AND ((previo."accion" = 'view' AND nuevo."accion" = 'view')
		OR (previo."accion" = 'edit' AND nuevo."accion" IN ('create', 'edit')))
ON CONFLICT DO NOTHING;
