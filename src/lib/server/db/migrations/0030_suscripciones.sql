CREATE TABLE "cobros_suscripcion" (
	"id" serial PRIMARY KEY NOT NULL,
	"suscripcion_id" integer NOT NULL,
	"mp_cobro_id" bigint NOT NULL,
	"mp_pago_id" bigint,
	"estado" text NOT NULL,
	"estado_pago" text,
	"monto" numeric(14, 2) NOT NULL,
	"fecha_debito" timestamp with time zone,
	"meses_acreditados" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "cobros_suscripcion_mp_cobro_id_unique" UNIQUE("mp_cobro_id")
);
--> statement-breakpoint
CREATE TABLE "suscripciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"estado" text DEFAULT 'prueba' NOT NULL,
	"precio_mensual" numeric(14, 2) NOT NULL,
	"prueba_hasta" timestamp with time zone,
	"pagado_hasta" timestamp with time zone,
	"email_pagador" text,
	"mp_preapproval_id" text,
	"mp_estado" text,
	"mp_proximo_cobro" timestamp with time zone,
	"sincronizada_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone,
	CONSTRAINT "suscripciones_empresa_id_unique" UNIQUE("empresa_id"),
	CONSTRAINT "suscripciones_mp_preapproval_id_unique" UNIQUE("mp_preapproval_id")
);
--> statement-breakpoint
ALTER TABLE "suscripciones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "empresas" ADD COLUMN "facturacion" text DEFAULT 'suscripcion' NOT NULL;--> statement-breakpoint
ALTER TABLE "cobros_suscripcion" ADD CONSTRAINT "cobros_suscripcion_suscripcion_id_suscripciones_id_fk" FOREIGN KEY ("suscripcion_id") REFERENCES "public"."suscripciones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_cobros_suscripcion" ON "cobros_suscripcion" USING btree ("suscripcion_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "suscripciones" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
UPDATE "empresas" SET "facturacion" = 'exenta';
