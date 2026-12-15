CREATE TABLE "chequeras" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"cuenta_id" integer NOT NULL,
	"desde" bigint NOT NULL,
	"hasta" bigint NOT NULL,
	"inutilizados" bigint[] DEFAULT '{}' NOT NULL,
	"usuario_id" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "chequeras_rango_valido" CHECK ("chequeras"."desde" > 0 AND "chequeras"."hasta" >= "chequeras"."desde" AND "chequeras"."hasta" - "chequeras"."desde" < 1000)
);
--> statement-breakpoint
ALTER TABLE "chequeras" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chequeras" ADD CONSTRAINT "chequeras_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chequeras" ADD CONSTRAINT "chequeras_cuenta_id_cuentas_fondos_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas_fondos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chequeras" ADD CONSTRAINT "chequeras_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_chequeras_cuenta" ON "chequeras" USING btree ("cuenta_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "chequeras" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());