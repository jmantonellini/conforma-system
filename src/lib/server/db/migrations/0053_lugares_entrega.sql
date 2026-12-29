CREATE TABLE "lugar_responsables" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"lugar_id" integer NOT NULL,
	"usuario_id" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lugar_responsables" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "lugares" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"contacto_id" integer NOT NULL,
	"deposito_id" integer NOT NULL,
	"nombre" text NOT NULL,
	"direccion" text,
	"localidad" text,
	"provincia" text,
	"latitud" double precision,
	"longitud" double precision,
	"observaciones" text,
	"activo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "lugares_coordenadas" CHECK (num_nonnulls("lugares"."latitud", "lugares"."longitud") in (0, 2))
);
--> statement-breakpoint
ALTER TABLE "lugares" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "empresas" ALTER COLUMN "modulos" SET DEFAULT '{"cotizaciones","pedidos","fabricacion","envios","productos","autopartes","insumos","compras","stock","reportes","finanzas","entregas"}';--> statement-breakpoint
ALTER TABLE "lugar_responsables" ADD CONSTRAINT "lugar_responsables_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lugar_responsables" ADD CONSTRAINT "lugar_responsables_lugar_id_lugares_id_fk" FOREIGN KEY ("lugar_id") REFERENCES "public"."lugares"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lugar_responsables" ADD CONSTRAINT "lugar_responsables_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_contacto_id_contactos_id_fk" FOREIGN KEY ("contacto_id") REFERENCES "public"."contactos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lugares" ADD CONSTRAINT "lugares_deposito_id_depositos_id_fk" FOREIGN KEY ("deposito_id") REFERENCES "public"."depositos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_lugar_responsables" ON "lugar_responsables" USING btree ("lugar_id","usuario_id");--> statement-breakpoint
CREATE INDEX "idx_lugar_responsables_usuario" ON "lugar_responsables" USING btree ("usuario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_lugares_contacto_nombre" ON "lugares" USING btree ("contacto_id",lower("nombre"));--> statement-breakpoint
CREATE INDEX "idx_lugares_empresa" ON "lugares" USING btree ("empresa_id");--> statement-breakpoint
CREATE INDEX "idx_lugares_deposito" ON "lugares" USING btree ("deposito_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "lugar_responsables" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "lugares" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));