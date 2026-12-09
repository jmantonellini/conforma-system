INSERT INTO "permisos" ("accion", "modulo")
SELECT 'importes', d."modulo"
FROM (VALUES ('cotizaciones'), ('pedidos'), ('fabricacion'), ('contactos'), ('productos'), ('insumos'), ('reportes')) AS d("modulo")
WHERE NOT EXISTS (
	SELECT 1 FROM "permisos" p WHERE p."modulo" = d."modulo" AND p."accion" = 'importes'
);
--> statement-breakpoint
INSERT INTO "roles_permisos" ("rol_id", "permiso_id")
SELECT DISTINCT global."rol_id", nuevo."id"
FROM "roles_permisos" global
JOIN "permisos" pg ON pg."id" = global."permiso_id" AND pg."modulo" = 'importes' AND pg."accion" = 'view'
JOIN "roles_permisos" vista ON vista."rol_id" = global."rol_id"
JOIN "permisos" pv ON pv."id" = vista."permiso_id" AND pv."accion" = 'view'
JOIN "permisos" nuevo ON nuevo."modulo" = pv."modulo" AND nuevo."accion" = 'importes'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM "permisos" WHERE "modulo" = 'importes';
