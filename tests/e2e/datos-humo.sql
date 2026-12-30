UPDATE empresas SET modulos = array_append(modulos, 'entregas')
WHERE id = empresa_actual() AND NOT 'entregas' = ANY (modulos);
UPDATE empresas SET modulos = array_append(modulos, 'personal')
WHERE id = empresa_actual() AND NOT 'personal' = ANY (modulos);

INSERT INTO contactos (id, razon_social, es_cliente, es_distribuidor)
VALUES (900001, 'Humo Cliente', true, false), (900002, 'Humo Proveedor', false, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO proveedores (id, contacto_id) VALUES (900001, 900002) ON CONFLICT (id) DO NOTHING;

INSERT INTO lugares (id, contacto_id, deposito_id, nombre)
SELECT 900001, 900001, (SELECT min(id) FROM depositos), 'Humo Lugar'
ON CONFLICT (id) DO NOTHING;

INSERT INTO productos (id, codigo, nombre) VALUES (900001, 'HUMO-P', 'Humo Producto')
ON CONFLICT (id) DO NOTHING;

INSERT INTO insumos (id, codigo, nombre) VALUES (900001, 'HUMO-I', 'Humo Insumo')
ON CONFLICT (id) DO NOTHING;

INSERT INTO ordenes_entrega (id, numero, lugar_id, deposito_id, estado, notas)
SELECT v.id, v.id, 900001, (SELECT min(id) FROM depositos), v.estado, 'Humo notas'
FROM (VALUES (900001, 'por_preparar'), (900002, 'preparada')) AS v (id, estado)
ON CONFLICT (id) DO NOTHING;
INSERT INTO orden_entrega_lineas (id, orden_entrega_id, posicion, insumo_id, unidad, cantidad, cantidad_preparada)
VALUES (900001, 900001, 0, 900001, 'un', 2, NULL), (900002, 900002, 0, 900001, 'un', 2, 2)
ON CONFLICT (id) DO NOTHING;

INSERT INTO plantillas_insumos (id, nombre) VALUES (900001, 'Humo Plantilla') ON CONFLICT (id) DO NOTHING;
INSERT INTO plantilla_insumos_items (id, plantilla_id, insumo_id, cantidad) VALUES (900001, 900001, 900001, 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO cotizaciones (id, numero_cotizacion, contacto_id, descripcion, estado_id)
SELECT 900001, 'HUMO-1', 900001, 'Humo cotización', id FROM estados WHERE flujo = 'cotizacion' AND slug = 'ingresada'
ON CONFLICT (id) DO NOTHING;
INSERT INTO lineas_cotizacion (id, cotizacion_id, producto_id, descripcion, cantidad, precio_unitario)
VALUES (900001, 900001, 900001, 'Humo línea', 1, 100) ON CONFLICT (id) DO NOTHING;

INSERT INTO pedidos (id, numero_pedido, contacto_id, fecha_pedido, estado_id, precio_total)
SELECT 900001, 'HUMO-1', 900001, now(), id, 100 FROM estados WHERE flujo = 'pedido' AND slug = 'pendiente'
ON CONFLICT (id) DO NOTHING;
INSERT INTO lineas_pedido (id, pedido_id, producto_id, cantidad, precio_unitario)
VALUES (900001, 900001, 900001, 1, 100) ON CONFLICT (id) DO NOTHING;
INSERT INTO pagos (id, pedido_id, monto, monto_aplicado, fecha_pago, metodo_pago)
VALUES (900001, 900001, 10, 10, now(), 'efectivo') ON CONFLICT (id) DO NOTHING;

INSERT INTO transportistas (id, nombre) VALUES (900001, 'Humo Transporte') ON CONFLICT (id) DO NOTHING;
INSERT INTO envios (id, pedido_id, transportista_id, estado) VALUES (900001, 900001, 900001, 'en_transito')
ON CONFLICT (id) DO NOTHING;

INSERT INTO ordenes_fabricacion (id, linea_pedido_id, producto_id, nombre_trabajo)
VALUES (900001, 900001, 900001, 'Humo Trabajo') ON CONFLICT (id) DO NOTHING;
INSERT INTO unidades_fabricacion (id, orden_fabricacion_id, numero_serie, estado_id, producto_id, pedido_id, linea_pedido_id)
SELECT 900001, 900001, 'HUMO-S1', id, 900001, 900001, 900001 FROM estados WHERE flujo = 'fabricacion' AND slug = 'preparando_material'
ON CONFLICT (id) DO NOTHING;

INSERT INTO ordenes_compra (id, numero, proveedor_id, estado, total) VALUES (900001, 900001, 900001, 'borrador', 100)
ON CONFLICT (id) DO NOTHING;
INSERT INTO orden_compra_lineas (id, orden_compra_id, posicion, insumo_id, descripcion, cantidad, precio_unitario)
VALUES (900001, 900001, 1, 900001, 'Humo Insumo', 1, 100) ON CONFLICT (id) DO NOTHING;

INSERT INTO ordenes_compra (id, numero, proveedor_id, estado, total) VALUES (900002, 900002, 900001, 'enviada', 100)
ON CONFLICT (id) DO NOTHING;
INSERT INTO orden_compra_lineas (id, orden_compra_id, posicion, insumo_id, descripcion, cantidad, precio_unitario)
VALUES (900002, 900002, 1, 900001, 'Humo Insumo', 1, 100) ON CONFLICT (id) DO NOTHING;

INSERT INTO cuentas_contables (id, codigo, nombre, tipo) VALUES (900001, '9.9', 'Humo Cuenta', 'activo')
ON CONFLICT (id) DO NOTHING;
INSERT INTO cuentas_fondos (id, nombre, tipo) VALUES (900001, 'Humo Banco', 'banco') ON CONFLICT (id) DO NOTHING;

INSERT INTO recibos (id, numero, contacto_id, fecha, total) VALUES (900001, 900001, 900001, now(), 100)
ON CONFLICT (id) DO NOTHING;
INSERT INTO recibo_medios (id, recibo_id, tipo, importe, cuenta_id) VALUES (900001, 900001, 'efectivo', 100, 900001)
ON CONFLICT (id) DO NOTHING;
INSERT INTO movimientos_fondos (id, cuenta_id, fecha, importe, tipo) VALUES (900001, 900001, now(), 100, 'ingreso')
ON CONFLICT (id) DO NOTHING;
INSERT INTO cheques (id, tipo, banco, numero, fecha_pago, importe, estado, contacto_id)
VALUES (900001, 'tercero', 'Humo', '1', now(), 100, 'en_cartera', 900001) ON CONFLICT (id) DO NOTHING;
INSERT INTO cheques (id, tipo, banco, numero, fecha_pago, importe, estado, cuenta_id, proveedor_id)
VALUES (900002, 'propio', 'Humo', '2', now(), 100, 'emitido', 900001, 900001) ON CONFLICT (id) DO NOTHING;

INSERT INTO comprobantes_compra (id, proveedor_id, tipo, punto_venta, numero, fecha, total, neto_gravado)
VALUES (900001, 900001, 'FA', 1, 1, now(), 100, 100) ON CONFLICT (id) DO NOTHING;
INSERT INTO ordenes_pago (id, numero, proveedor_id, fecha, total) VALUES (900001, 900001, 900001, now(), 100)
ON CONFLICT (id) DO NOTHING;
INSERT INTO orden_pago_medios (id, orden_pago_id, tipo, importe, cuenta_id) VALUES (900001, 900001, 'efectivo', 100, 900001)
ON CONFLICT (id) DO NOTHING;

INSERT INTO facturas (id, tipo, punto_venta, fecha, contacto_id, receptor_razon_social, receptor_documento_tipo, receptor_documento, receptor_condicion_iva, total, neto_gravado, estado, numero, cae, cae_vencimiento, simulada)
VALUES (900001, 'FB', 1, now(), 900001, 'Humo Cliente', 99, '0', 'consumidor_final', 100, 100, 'autorizada', 1, '1', now(), true)
ON CONFLICT (id) DO NOTHING;
INSERT INTO factura_lineas (id, factura_id, orden, descripcion, cantidad, precio_unitario, importe)
VALUES (900001, 900001, 1, 'Humo', 1, 100, 100) ON CONFLICT (id) DO NOTHING;

INSERT INTO tareas (id, titulo) VALUES (900001, 'Humo Tarea') ON CONFLICT (id) DO NOTHING;

INSERT INTO empleados (id, nombre, apellido) VALUES (900001, 'Humo', 'Activo') ON CONFLICT (id) DO NOTHING;
INSERT INTO empleados (id, nombre, apellido, activo, fecha_baja) VALUES (900002, 'Humo', 'Baja', false, now())
ON CONFLICT (id) DO NOTHING;
