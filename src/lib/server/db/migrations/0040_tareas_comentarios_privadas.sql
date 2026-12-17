CREATE TABLE "tareas_comentarios" (
	"id" serial PRIMARY KEY NOT NULL,
	"empresa_id" integer DEFAULT empresa_actual() NOT NULL,
	"tarea_id" integer NOT NULL,
	"usuario_id" integer,
	"texto" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "tareas_comentarios" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tareas" ADD COLUMN "privada" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tareas_comentarios" ADD CONSTRAINT "tareas_comentarios_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tareas_comentarios" ADD CONSTRAINT "tareas_comentarios_tarea_id_tareas_id_fk" FOREIGN KEY ("tarea_id") REFERENCES "public"."tareas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tareas_comentarios" ADD CONSTRAINT "tareas_comentarios_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_tareas_comentarios_tarea" ON "tareas_comentarios" USING btree ("tarea_id");--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "tareas_comentarios" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());