ALTER TABLE "usuarios" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "aislamiento_empresa" ON "usuarios" AS PERMISSIVE FOR ALL TO public USING (empresa_id = empresa_actual()) WITH CHECK (empresa_id = empresa_actual());--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'conforma_app') THEN
		CREATE ROLE conforma_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
	END IF;
END $$;--> statement-breakpoint
GRANT conforma_app TO CURRENT_USER;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO conforma_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO conforma_app;--> statement-breakpoint
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO conforma_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO conforma_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO conforma_app;--> statement-breakpoint
CREATE OR REPLACE FUNCTION empresa_actual() RETURNS integer LANGUAGE sql STABLE AS $$
	SELECT coalesce(
		nullif(current_setting('app.empresa_id', true), '')::integer,
		CASE WHEN current_user = 'conforma_app' THEN NULL ELSE (SELECT min(id) FROM empresas) END
	)
$$;
