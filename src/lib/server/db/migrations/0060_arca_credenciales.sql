CREATE TABLE "arca_credenciales" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"cuit" text,
	"alias" text,
	"certificado" text,
	"clave_cifrada" text,
	"vence_at" timestamp with time zone,
	"cargado_at" timestamp with time zone,
	"cargado_por" integer,
	"solicitud_csr" text,
	"solicitud_clave_cifrada" text,
	"solicitud_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "arca_credenciales_empresa_id_unique" UNIQUE("empresa_id"),
	CONSTRAINT "arca_credenciales_certificado_completo" CHECK (num_nonnulls("arca_credenciales"."cuit", "arca_credenciales"."certificado", "arca_credenciales"."clave_cifrada", "arca_credenciales"."vence_at") in (0, 4)),
	CONSTRAINT "arca_credenciales_solicitud_completa" CHECK (num_nonnulls("arca_credenciales"."solicitud_csr", "arca_credenciales"."solicitud_clave_cifrada") in (0, 2))
);
--> statement-breakpoint
ALTER TABLE "arca_credenciales" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "arca_credenciales" ADD CONSTRAINT "arca_credenciales_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arca_credenciales" ADD CONSTRAINT "arca_credenciales_cargado_por_usuarios_id_fk" FOREIGN KEY ("cargado_por") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "arca_credenciales" AS PERMISSIVE FOR ALL TO public USING (empresa_id = (select empresa_actual())) WITH CHECK (empresa_id = (select empresa_actual()));