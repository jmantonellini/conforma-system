CREATE FUNCTION sede_actual() RETURNS integer LANGUAGE sql STABLE AS $$
	SELECT nullif(current_setting('app.sede_id', true), '')::integer
$$;--> statement-breakpoint
CREATE FUNCTION ultimo_numero(tabla text) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
	SELECT CASE tabla
		WHEN 'ordenes_entrega' THEN (SELECT coalesce(max(numero), 0) FROM ordenes_entrega WHERE empresa_id = empresa_actual())
		WHEN 'ordenes_compra' THEN (SELECT coalesce(max(numero), 0) FROM ordenes_compra WHERE empresa_id = empresa_actual())
	END
$$;--> statement-breakpoint
CREATE POLICY "limite_sede" ON "sedes" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or id = (select sede_actual()));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "depositos" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or sede_id = (select sede_actual()));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "movimientos_insumos" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or deposito_id in (select id from depositos));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "reglas_reposicion" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or deposito_id in (select id from depositos));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "orden_compra_lineas" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or orden_compra_id in (select id from ordenes_compra));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "ordenes_compra" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or deposito_id in (select id from depositos));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "recepcion_compra_lineas" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or recepcion_id in (select id from recepciones_compra));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "recepciones_compra" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or orden_compra_id in (select id from ordenes_compra));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "lugar_responsables" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or lugar_id in (select id from lugares));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "lugares" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or deposito_id in (select id from depositos));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "orden_entrega_lineas" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or orden_entrega_id in (select id from ordenes_entrega));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "ordenes_entrega" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or deposito_id in (select id from depositos));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "factura_lineas" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or factura_id in (select id from facturas));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "facturas" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or punto_venta in (select punto_venta from sedes));--> statement-breakpoint
CREATE POLICY "limite_sede" ON "adjuntos" AS RESTRICTIVE FOR ALL TO public USING ((select sede_actual()) is null or ((orden_entrega_id is null or orden_entrega_id in (select id from ordenes_entrega)) and (empleado_id is null or empleado_id in (select id from empleados where sede_id = (select sede_actual())))));--> statement-breakpoint
INSERT INTO "permisos" ("accion", "modulo")
SELECT 'view', 'sedes'
WHERE NOT EXISTS (SELECT 1 FROM "permisos" WHERE "modulo" = 'sedes' AND "accion" = 'view');
