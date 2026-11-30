UPDATE "estados" SET "orden" = "orden" + 1
WHERE "flujo" = 'pedido' AND "orden" >= 1
	AND NOT EXISTS (
		SELECT 1 FROM "estados" x
		WHERE x."empresa_id" = "estados"."empresa_id" AND x."flujo" = 'pedido' AND x."slug" = 'preparando_material'
	);--> statement-breakpoint
INSERT INTO "estados" ("empresa_id", "flujo", "nombre", "slug", "grupo", "orden", "color", "es_final")
SELECT e."empresa_id", 'pedido', 'Preparando material', 'preparando_material', 'proceso', 1, 'secondary', false
FROM "estados" e
WHERE e."flujo" = 'pedido' AND e."slug" = 'pendiente'
	AND NOT EXISTS (
		SELECT 1 FROM "estados" x
		WHERE x."empresa_id" = e."empresa_id" AND x."flujo" = 'pedido' AND x."slug" = 'preparando_material'
	);--> statement-breakpoint
INSERT INTO "transiciones_estado" ("empresa_id", "estado_origen_id", "estado_destino_id")
SELECT o."empresa_id", o."id", d."id"
FROM (VALUES
	('pendiente', 'preparando_material'),
	('preparando_material', 'en_produccion'),
	('preparando_material', 'pendiente'),
	('preparando_material', 'demorado'),
	('preparando_material', 'cancelado'),
	('en_produccion', 'preparando_material'),
	('demorado', 'preparando_material')
) AS t(origen, destino)
JOIN "estados" o ON o."flujo" = 'pedido' AND o."slug" = t.origen
JOIN "estados" d ON d."flujo" = 'pedido' AND d."slug" = t.destino AND d."empresa_id" = o."empresa_id"
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "pedidos" p SET "estado_id" = nuevo."id"
FROM "estados" actual, "estados" nuevo
WHERE actual."id" = p."estado_id"
	AND actual."slug" = 'en_produccion'
	AND nuevo."empresa_id" = p."empresa_id" AND nuevo."flujo" = 'pedido' AND nuevo."slug" = 'preparando_material'
	AND EXISTS (
		SELECT 1 FROM "unidades_fabricacion" u
		JOIN "ordenes_fabricacion" o ON o."id" = u."orden_fabricacion_id"
		JOIN "lineas_pedido" l ON l."id" = o."linea_pedido_id"
		JOIN "estados" eu ON eu."id" = u."estado_id"
		WHERE l."pedido_id" = p."id" AND eu."slug" = 'preparando_material'
	)
	AND NOT EXISTS (
		SELECT 1 FROM "unidades_fabricacion" u
		JOIN "ordenes_fabricacion" o ON o."id" = u."orden_fabricacion_id"
		JOIN "lineas_pedido" l ON l."id" = o."linea_pedido_id"
		JOIN "estados" eu ON eu."id" = u."estado_id"
		WHERE l."pedido_id" = p."id" AND eu."slug" IN ('en_produccion', 'limpieza', 'terminado')
	);
