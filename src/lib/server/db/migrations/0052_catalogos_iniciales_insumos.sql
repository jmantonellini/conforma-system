INSERT INTO "tipos_insumo" ("empresa_id", "codigo", "nombre")
SELECT e."id", 'general', 'General'
FROM "empresas" e
WHERE NOT EXISTS (SELECT 1 FROM "tipos_insumo" t WHERE t."empresa_id" = e."id");--> statement-breakpoint
INSERT INTO "unidades_medida" ("empresa_id", "codigo", "nombre", "dimension")
SELECT e."id", u."codigo", u."nombre", 'general'
FROM "empresas" e
CROSS JOIN (VALUES
	('unidad', 'Unidad'),
	('par', 'Par'),
	('rollo', 'Rollo'),
	('kg', 'Kilo'),
	('litro', 'Litro'),
	('metro', 'Metro')
) AS u("codigo", "nombre")
WHERE NOT EXISTS (SELECT 1 FROM "unidades_medida" m WHERE m."empresa_id" = e."id");
