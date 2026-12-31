import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import * as c from './odoo/convertir.mjs';

const { values: opciones } = parseArgs({
	options: {
		empresa: { type: 'string' },
		archivos: { type: 'string' },
		informe: { type: 'string' },
		dolar: { type: 'string' },
		aplicar: { type: 'boolean', default: false }
	}
});
if (!process.env.ODOO_URL || !process.env.DATABASE_URL || !opciones.empresa) {
	console.error(
		'Uso: ODOO_URL=... DATABASE_URL=... node scripts/importar-odoo.mjs --empresa <subdominio> [--archivos <filestore>] [--dolar <cotización>] [--informe <archivo>] [--aplicar]'
	);
	process.exit(1);
}

process.on('uncaughtException', async (error) => {
	const origen = error.cause ?? error;
	const lineas = String(error.stack).match(/importar-odoo\.mjs:\d+|grupos\.mjs:\d+/g) ?? [];
	const propio = !origen.code && error.constructor === Error;
	console.error(
		`[odoo] Falló y no se aplicó lo pendiente: ${[propio ? error.message : origen.constructor.name, origen.code, origen.table, origen.column, origen.constraint, ...lineas.slice(0, 4)].filter(Boolean).join(' · ')}`
	);
	if (opciones.informe) {
		await writeFile(opciones.informe, `${origen.stack}\n${origen.detail ?? ''}\n`, { mode: 0o600 });
	}
	process.exit(1);
});

const conteo = new Map();
const detalles = [];
const contar = (nombre, cantidad = 1) => conteo.set(nombre, (conteo.get(nombre) ?? 0) + cantidad);
const avisar = (tipo, detalle) => {
	contar(`AVISO ${tipo}`);
	detalles.push(`${tipo}: ${detalle}`);
};

const odoo = new pg.Client({ connectionString: process.env.ODOO_URL });
const erp = new pg.Client({ connectionString: process.env.DATABASE_URL });
pg.types.setTypeParser(1082, (valor) => valor);
pg.types.setTypeParser(1114, (valor) => valor);
pg.types.setTypeParser(1700, Number);
await Promise.all([odoo.connect(), erp.connect()]);
await odoo.query('begin transaction isolation level repeatable read read only');

const tablas = new Set(
	(
		await odoo.query(
			`select table_name from information_schema.tables where table_schema = 'public'`
		)
	).rows.map((fila) => fila.table_name)
);
async function leer(tabla, condicion = 'true') {
	if (!tablas.has(tabla)) {
		avisar('tabla de Odoo ausente', tabla);
		return [];
	}
	const orden = (
		await odoo.query(
			`select 1 from information_schema.columns where table_name = $1 and column_name = 'id' and table_schema = 'public'`,
			[tabla]
		)
	).rowCount;
	return (
		await odoo.query(
			`select * from "${tabla}" t where ${condicion}${orden ? ' order by t.id' : ''}`
		)
	).rows;
}
const porId = (filas) => new Map(filas.map((fila) => [fila.id, fila]));

const una = async (texto, valores = []) => (await erp.query(texto, valores)).rows[0];
const filas = async (texto, valores = []) => (await erp.query(texto, valores)).rows;
async function insertar(tabla, valores) {
	const campos = Object.keys(valores);
	const { id } = await una(
		`insert into ${tabla} (${campos.join(', ')}) values (${campos.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
		Object.values(valores)
	);
	return id;
}
async function insertarVarios(tabla, lista) {
	for (let i = 0; i < lista.length; i += 500) {
		const grupo = lista.slice(i, i + 500);
		const campos = Object.keys(grupo[0]);
		const parametros = [];
		const tuplas = grupo.map(
			(fila) => `(${campos.map((campo) => `$${parametros.push(fila[campo])}`).join(', ')})`
		);
		await erp.query(
			`insert into ${tabla} (${campos.join(', ')}) values ${tuplas.join(', ')}`,
			parametros
		);
	}
}
async function modificar(tabla, id, valores) {
	const campos = Object.keys(valores);
	if (!campos.length) return;
	await erp.query(
		`update ${tabla} set ${campos.map((campo, i) => `${campo} = $${i + 2}`).join(', ')} where id = $1`,
		[id, ...Object.values(valores)]
	);
}

await erp.query('begin');
const empresa = await una(`select id, razon_social from empresas where subdominio = $1`, [
	opciones.empresa
]);
if (!empresa) throw new Error('No existe una empresa con ese subdominio');
await erp.query(`create schema if not exists importacion`);
await erp.query(
	`create table if not exists importacion.odoo (empresa_id integer not null, tipo text not null, odoo_id integer not null, id integer not null, primary key (empresa_id, tipo, odoo_id))`
);
await erp.query(`grant usage on schema importacion to conforma_app`);
await erp.query(`grant select, insert, delete on importacion.odoo to conforma_app`);
const usuariosTomados = new Set(
	(await filas(`select lower(username) u from usuarios`)).map((fila) => fila.u)
);
const ajeno = async () =>
	(
		await una(
			`select md5(string_agg(t.x, ',' order by t.x)) huella from (${[
				'contactos',
				'insumos',
				'empleados',
				'usuarios',
				'movimientos_insumos',
				'roles'
			]
				.map(
					(tabla) =>
						`select '${tabla}' || count(*) || coalesce(max(id), 0) x from ${tabla} where empresa_id <> ${empresa.id}`
				)
				.join(' union all ')}) t`
		)
	).huella;
const huellaAjena = await ajeno();
await erp.query(`select set_config('app.empresa_id', $1, true)`, [String(empresa.id)]);
await erp.query(`set local role conforma_app`);

const mapas = new Map();
for (const { tipo, odoo_id, id } of await filas(
	`select tipo, odoo_id, id from importacion.odoo where empresa_id = $1`,
	[empresa.id]
)) {
	if (!mapas.has(tipo)) mapas.set(tipo, new Map());
	mapas.get(tipo).set(odoo_id, id);
}
const de = (tipo, odooId) => mapas.get(tipo)?.get(odooId) ?? null;
const conocidos = (tipo) => new Set(mapas.get(tipo)?.values() ?? []);
async function anotar(tipo, odooId, id) {
	if (!mapas.has(tipo)) mapas.set(tipo, new Map());
	mapas.get(tipo).set(odooId, id);
	await erp.query(`insert into importacion.odoo values ($1, $2, $3, $4)`, [
		empresa.id,
		tipo,
		odooId,
		id
	]);
}
async function vincular(tipo, odooId, buscar, crear) {
	const previo = de(tipo, odooId);
	if (previo) return previo;
	const existente = buscar();
	contar(`${tipo} ${existente ? 'ya cargados' : 'nuevos'}`);
	const id = existente ?? (await crear());
	await anotar(tipo, odooId, id);
	return id;
}

const companias = await leer('res_company');
const almacenes = await leer('stock_warehouse');
const ubicacionesStock = await leer('stock_location');
const principal = Math.min(...companias.map((compania) => compania.id));
const PROVINCIAS_SEDE = [
	{ si: /cordoba/, nombre: 'Córdoba', punto_venta: 6 },
	{ si: /venado/, nombre: 'Venado Tuerto', punto_venta: 5 },
	{ si: /tucuman/, nombre: 'Tucumán', punto_venta: null }
];
const sedesActuales = await filas(`select id, nombre, punto_venta from sedes`);
for (const compania of companias) {
	if (compania.id === principal && companias.length > 1) continue;
	const nombre = c.traducido(compania.name);
	const conocida = PROVINCIAS_SEDE.find(({ si }) => si.test(c.clave(nombre)));
	const destino = conocida?.nombre ?? nombre;
	await vincular(
		'sede',
		compania.id,
		() =>
			sedesActuales.find(
				(sede) =>
					c.clave(sede.nombre) === c.clave(destino) || conocida?.si.test(c.clave(sede.nombre))
			)?.id,
		() => {
			const libre = !sedesActuales.some((sede) => sede.punto_venta === conocida?.punto_venta);
			return insertar('sedes', {
				nombre: destino,
				punto_venta: libre ? (conocida?.punto_venta ?? null) : null
			});
		}
	);
}
const depositosActuales = await filas(`select id, nombre, codigo, sede_id from depositos`);
for (const almacen of almacenes) {
	const nombre = c.traducido(almacen.name);
	const sede_id = de('sede', almacen.company_id);
	const id = await vincular(
		'deposito',
		almacen.id,
		() =>
			depositosActuales.find(
				(deposito) =>
					c.clave(deposito.nombre) === c.clave(nombre) ||
					c.clave(deposito.codigo) === c.clave(almacen.code) ||
					(sede_id && deposito.sede_id === sede_id)
			)?.id,
		() => insertar('depositos', { codigo: c.limpiar(almacen.code), nombre, sede_id })
	);
	if (sede_id) {
		await erp.query(`update depositos set sede_id = $2 where id = $1 and sede_id is null`, [
			id,
			sede_id
		]);
	}
}

const unidadesActuales = await filas(`select id, codigo, nombre from unidades_medida`);
const EQUIVALENTES = {
	units: 'unidad',
	unidades: 'unidad',
	unit: 'unidad',
	u: 'unidad',
	l: 'litro',
	lt: 'litro',
	lts: 'litro',
	litros: 'litro',
	m: 'metro',
	kilos: 'kg',
	kilogramo: 'kg'
};
const unidadesOdoo = porId(await leer('uom_uom'));
const nombreUnidad = (id) => c.traducido(unidadesOdoo.get(id)?.name) || 'unidad';
for (const id of unidadesOdoo.keys()) {
	const nombre = nombreUnidad(id);
	const buscada = EQUIVALENTES[c.clave(nombre)] ?? c.clave(nombre);
	const usada = (await odoo.query(`select 1 from product_template where uom_id = $1 limit 1`, [id]))
		.rowCount;
	if (!usada) continue;
	await vincular(
		'unidad',
		id,
		() =>
			unidadesActuales.find(
				(unidad) => c.clave(unidad.codigo) === buscada || c.clave(unidad.nombre) === buscada
			)?.id,
		() => insertar('unidades_medida', { codigo: buscada, nombre, dimension: 'general' })
	);
}

const categorias = await leer('product_category');
const productos = await leer('product_product');
const plantillas = porId(await leer('product_template'));
const categoriasUsadas = new Set();
for (const { categ_id } of plantillas.values()) {
	let actual = categ_id;
	while (actual && !categoriasUsadas.has(actual)) {
		categoriasUsadas.add(actual);
		actual = categorias.find((categoria) => categoria.id === actual)?.parent_id;
	}
}
const categoriasActuales = await filas(`select id, nombre, padre_id from categorias_insumos`);
const pendientes = categorias.filter((categoria) => categoriasUsadas.has(categoria.id));
while (pendientes.length) {
	const i = pendientes.findIndex(
		(categoria) => !pendientes.some((otra) => otra.id === categoria.parent_id)
	);
	const [categoria] = pendientes.splice(Math.max(i, 0), 1);
	const nombre = c.traducido(categoria.name);
	const padre_id = de('categoria', categoria.parent_id);
	await vincular(
		'categoria',
		categoria.id,
		() =>
			categoriasActuales.find(
				(actual) => c.clave(actual.nombre) === c.clave(nombre) && actual.padre_id === padre_id
			)?.id,
		() => insertar('categorias_insumos', { nombre, padre_id })
	);
}

const marcas = porId(await leer('product_brand'));
const atributos = porId(await leer('product_attribute'));
const valoresAtributo = porId(await leer('product_attribute_value'));
const valoresPlantilla = porId(await leer('product_template_attribute_value'));
const combinaciones = Map.groupBy(
	await leer('product_variant_combination'),
	(fila) => fila.product_product_id
);
const usadosEnOdoo = new Set();
for (const [tabla, campo] of [
	['cleangroup_supply_order_line', 'product_id'],
	['cleangroup_supply_order_line', 'stock_product_id'],
	['stock_quant', 'product_id'],
	['stock_warehouse_orderpoint', 'product_id'],
	['purchase_order_line', 'product_id']
]) {
	for (const fila of await leer(tabla, `t."${campo}" is not null`)) usadosEnOdoo.add(fila[campo]);
}
const insumosActuales = await filas(`select id, codigo, nombre, marca, variante from insumos`);
const codigoUnico = c.repartidor(insumosActuales.map((insumo) => insumo.codigo));
const [tipoGeneral] = await filas(
	`select id from tipos_insumo order by (codigo = 'general') desc, id limit 1`
);
const dolar = Number(opciones.dolar) || null;
const productosImportados = new Set();
const diluidos = new Map();
const conStock = new Set(
	(await leer('stock_quant', 't.quantity <> 0')).map((fila) => fila.product_id)
);
for (const producto of productos) {
	const plantilla = plantillas.get(producto.product_tmpl_id);
	const activo = Boolean(producto.active && plantilla.active);
	if (!activo && !usadosEnOdoo.has(producto.id)) continue;
	if (plantilla.type === 'service' && !usadosEnOdoo.has(producto.id)) continue;
	const compuesto = plantilla.derived_component_id;
	if (compuesto && compuesto !== producto.id && !conStock.has(producto.id)) {
		diluidos.set(producto.id, {
			componente: compuesto,
			factor: Number(Number(plantilla.derived_component_qty || 1).toFixed(4)),
			nombre: c.traducido(plantilla.name),
			activo
		});
		continue;
	}
	productosImportados.add(producto.id);
	const nombre = c.traducido(plantilla.name);
	const detalle = c.separarAtributos(
		(combinaciones.get(producto.id) ?? []).flatMap((fila) => {
			const valor = valoresAtributo.get(
				valoresPlantilla.get(fila.product_template_attribute_value_id)?.product_attribute_value_id
			);
			return valor
				? [
						{
							atributo: c.traducido(atributos.get(valor.attribute_id)?.name),
							valor: c.traducido(valor.name)
						}
					]
				: [];
		})
	);
	const marca = c.traducido(marcas.get(plantilla.product_brand_id)?.name) || detalle.marca;
	const costoPesos = c.costoOdoo(producto.standard_price);
	if (costoPesos && !dolar) avisar('costo sin convertir', nombre);
	await vincular(
		'insumo',
		producto.id,
		() =>
			insumosActuales.find(
				(insumo) =>
					!conocidos('insumo').has(insumo.id) &&
					[
						[insumo.nombre, nombre],
						[insumo.marca, marca],
						[insumo.variante, detalle.variante]
					].every(([uno, otro]) => c.clave(uno) === c.clave(otro))
			)?.id,
		() =>
			insertar('insumos', {
				codigo: codigoUnico(
					c.limpiar(producto.default_code) || `CG-${String(producto.id).padStart(4, '0')}`,
					'-'
				),
				nombre,
				marca,
				variante: detalle.variante,
				tipo_id: tipoGeneral.id,
				categoria_id: de('categoria', plantilla.categ_id),
				unidad_id: de('unidad', plantilla.uom_id),
				costo_unitario: dolar ? Number((costoPesos / dolar).toFixed(4)) : 0,
				observaciones: c.textoPlano(c.traducido(plantilla.description)),
				activo
			})
	);
}

for (const [producto, { componente, factor, nombre, activo }] of diluidos) {
	const insumo_id = de('insumo', componente);
	if (!insumo_id || !(factor > 0)) {
		avisar('producto derivado sin componente', nombre);
		continue;
	}
	const actuales = await filas(
		`select id, nombre, factor from insumo_presentaciones where insumo_id = $1`,
		[insumo_id]
	);
	await vincular(
		'presentacion',
		producto,
		() =>
			actuales.find(
				(actual) => c.clave(actual.nombre) === c.clave(nombre) && Number(actual.factor) === factor
			)?.id,
		() =>
			insertar('insumo_presentaciones', {
				insumo_id,
				nombre: c.repartidor(actuales.map((actual) => actual.nombre))(nombre),
				factor,
				activo
			})
	);
}

const socios = porId(await leer('res_partner'));
const provincias = porId(await leer('res_country_state'));
const lugaresOdoo = await leer('cleangroup_location');
const proveedoresProducto = await leer('product_supplierinfo');
const compras = await leer('purchase_order');
const usuariosOdoo = await leer('res_users');
const empleadosOdoo = await leer('hr_employee');
const internos = new Set([
	...companias.map((compania) => compania.partner_id),
	...usuariosOdoo.map((usuario) => usuario.partner_id),
	...empleadosOdoo.flatMap((empleado) => [empleado.work_contact_id, empleado.address_home_id])
]);
const clientes = new Set(lugaresOdoo.map((lugar) => lugar.partner_id).filter(Boolean));
const proveen = new Set([
	...proveedoresProducto.map((fila) => fila.partner_id),
	...compras.map((compra) => compra.partner_id)
]);
const contactosActuales = await filas(`select id, razon_social, cuit from contactos`);
const cuitsTomados = new Set(contactosActuales.map((contacto) => contacto.cuit).filter(Boolean));
for (const socio of socios.values()) {
	const necesario = clientes.has(socio.id) || proveen.has(socio.id);
	const comercial = socio.active && !socio.parent_id && !internos.has(socio.id);
	const nombre = c.limpiar(socio.name || socio.complete_name);
	if ((!necesario && !comercial) || !nombre) continue;
	const cuit = c.cuitUtil(socio.vat);
	const es_cliente = clientes.has(socio.id) || !proveen.has(socio.id);
	const id = await vincular(
		'contacto',
		socio.id,
		() =>
			contactosActuales.find(
				(contacto) =>
					(cuit && contacto.cuit === cuit) ||
					(c.clave(contacto.razon_social) === c.clave(nombre) && (!cuit || !contacto.cuit))
			)?.id,
		() => {
			const propio = cuit && !cuitsTomados.has(cuit) ? cuit : null;
			if (cuit && !propio) avisar('CUIT repetido entre contactos', nombre);
			if (propio) cuitsTomados.add(propio);
			return insertar('contactos', {
				razon_social: nombre,
				cuit: propio,
				email: c.opcional(socio.email),
				telefono: c.opcional(socio.phone) ?? c.opcional(socio.mobile),
				calle: c.opcional([socio.street, socio.street2].filter(Boolean).join(', ')),
				ciudad: c.opcional(socio.city),
				codigo_postal: c.opcional(socio.zip),
				provincia:
					c.traducido(provincias.get(socio.state_id)?.name).replace(/ \(AR\)$/, '') || null,
				es_cliente,
				activo: Boolean(socio.active)
			});
		}
	);
	if (clientes.has(socio.id)) {
		await erp.query(`update contactos set es_cliente = true where id = $1`, [id]);
	}
	if (proveen.has(socio.id) && !de('proveedor', socio.id)) {
		const actual = await una(`select id from proveedores where contacto_id = $1`, [id]);
		await vincular(
			'proveedor',
			socio.id,
			() => actual?.id,
			() => insertar('proveedores', { contacto_id: id })
		);
	}
}
const preferidos = new Set(
	(await filas(`select insumo_id from insumo_proveedores where preferido`)).map((f) => f.insumo_id)
);
const monedas = porId(await leer('res_currency'));
for (const fila of proveedoresProducto.sort((a, b) => a.sequence - b.sequence || a.id - b.id)) {
	const variantes = fila.product_id
		? [fila.product_id]
		: productos.filter((p) => p.product_tmpl_id === fila.product_tmpl_id).map((p) => p.id);
	for (const variante of variantes) {
		const insumo_id = de('insumo', variante);
		const proveedor_id = de('proveedor', fila.partner_id);
		if (!insumo_id || !proveedor_id) continue;
		const { rowCount } = await erp.query(
			`insert into insumo_proveedores (insumo_id, proveedor_id, codigo_proveedor, ultimo_precio, moneda, preferido)
			 values ($1, $2, $3, $4, $5, $6) on conflict (empresa_id, insumo_id, proveedor_id) do nothing`,
			[
				insumo_id,
				proveedor_id,
				c.opcional(fila.product_code),
				Number(fila.price) || null,
				monedas.get(fila.currency_id)?.name === 'USD' ? 'USD' : 'ARS',
				!preferidos.has(insumo_id)
			]
		);
		if (rowCount) {
			preferidos.add(insumo_id);
			contar('proveedores por insumo');
		}
	}
}

const estructura = async (tipo, tabla, modelo) => {
	const actuales = await filas(`select id, nombre from ${tabla}`);
	const creados = new Map(actuales.map((fila) => [c.clave(fila.nombre), fila.id]));
	for (const fila of await leer(modelo)) {
		const nombre = c.traducido(fila.name).slice(0, 80);
		if (!nombre) continue;
		const id = await vincular(
			tipo,
			fila.id,
			() => creados.get(c.clave(nombre)),
			() => insertar(tabla, { nombre, activo: fila.active !== false })
		);
		creados.set(c.clave(nombre), id);
	}
};
await estructura('departamento', 'departamentos', 'hr_department');
await estructura('puesto', 'puestos', 'hr_job');

const nombreLugar = new Map(lugaresOdoo.map((lugar) => [lugar.id, c.limpiar(lugar.name)]));
const horarios = Map.groupBy(
	await leer('cleangroup_employee_schedule', `t.active is not false`),
	(fila) => fila.employee_id
);
const empleadosActuales = await filas(
	`select id, nombre, apellido, dni, legajo, lower(email) email from empleados`
);
const juntar = (...partes) =>
	[...new Set(partes.map(c.clave).join(' ').split(' '))].sort().join(' ');
const mismoEmpleado = (nombre) => (empleado) =>
	!conocidos('empleado').has(empleado.id) &&
	juntar(empleado.nombre, empleado.apellido) === juntar(nombre.replaceAll(',', ' '));
const libres = {
	dni: new Set(empleadosActuales.map((empleado) => empleado.dni)),
	legajo: new Set(empleadosActuales.map((empleado) => empleado.legajo)),
	email: new Set(empleadosActuales.map((empleado) => empleado.email))
};
const tomar = (campo, valor) => {
	if (!valor) return null;
	if (libres[campo].has(valor)) {
		avisar(`${campo} repetido entre empleados`, valor);
		return null;
	}
	libres[campo].add(valor);
	return valor;
};
const apellidoAntes = c.apellidoPrimero(empleadosOdoo.map((empleado) => c.limpiar(empleado.name)));
contar(`nombres con el apellido ${apellidoAntes ? 'primero' : 'al final'}`, 0);
for (const empleado of empleadosOdoo) {
	const completo = c.limpiar(empleado.name);
	await vincular(
		'empleado',
		empleado.id,
		() => empleadosActuales.find(mismoEmpleado(completo))?.id,
		() => {
			const baja = empleado.x_fecha_baja ?? (empleado.active ? null : empleado.departure_date);
			const notas = [
				c.textoPlano(empleado.x_notas),
				...(horarios.get(empleado.id) ?? []).map((fila) =>
					c.textoHorario(fila, nombreLugar.get(fila.location_id) ?? 'Sin lugar')
				),
				empleado.x_fecha_reclutamiento &&
					`Reclutamiento: ${empleado.x_fecha_reclutamiento.split('-').reverse().join('/')}`
			].filter(Boolean);
			const ingreso = empleado.x_fecha_ingreso ?? empleado.first_contract_date ?? null;
			return insertar('empleados', {
				...c.separarNombre(completo, apellidoAntes),
				email: tomar('email', c.clave(empleado.work_email || empleado.private_email) || null),
				telefono:
					c.opcional(empleado.mobile_phone) ??
					c.opcional(empleado.work_phone) ??
					c.opcional(empleado.private_phone),
				dni: tomar('dni', c.limpiar(empleado.identification_id).replace(/\D/g, '') || null),
				legajo: tomar('legajo', c.opcional(empleado.registration_number ?? empleado.barcode, 20)),
				direccion: c.opcional(
					[empleado.private_street, empleado.private_street2, empleado.private_city]
						.filter(Boolean)
						.join(', '),
					200
				),
				fecha_nacimiento: c.dia(empleado.birthday),
				fecha_ingreso: c.dia(ingreso),
				sede_id: de('sede', empleado.company_id),
				departamento_id: de('departamento', empleado.department_id),
				puesto_id: de('puesto', empleado.job_id),
				zona: c.opcional(empleado.x_zona, 80),
				horas_semanales: c.horas(empleado.x_hs_semanales),
				convenio: c.opcional(empleado.x_convenio, 100),
				categoria: c.opcional(empleado.x_categoria, 100),
				activo: Boolean(empleado.active) && !empleado.x_fecha_baja,
				fecha_baja: c.dia(baja),
				motivo_baja: c.opcional(empleado.x_motivo_baja ?? empleado.departure_description, 300),
				notas: notas.join('\n').slice(0, 4000) || null
			});
		}
	);
}
for (const empleado of empleadosOdoo) {
	const jefe = de('empleado', empleado.parent_id);
	const propio = de('empleado', empleado.id);
	if (!jefe || jefe === propio) continue;
	await erp.query(
		`update empleados set jefe_id = $2 where id = $1 and jefe_id is null
		 and not exists (
			with recursive arriba as (
				select id, jefe_id from empleados where id = $2
				union select e.id, e.jefe_id from empleados e join arriba a on e.id = a.jefe_id
			) select 1 from arriba where id = $1)`,
		[propio, jefe]
	);
}

const grupos = new Map(
	(await leer('ir_model_data', `t.model = 'res.groups'`)).map((fila) => [
		`${fila.module}.${fila.name}`,
		fila.res_id
	])
);
const nombresGrupo = porId(await leer('res_groups'));
const gruposDe = Map.groupBy(await leer('res_groups_users_rel'), (fila) => fila.uid);
const tieneGrupo = (usuario, xmlid) =>
	(gruposDe.get(usuario)?.map((fila) => fila.gid) ?? []).includes(grupos.get(xmlid));
const supervisa = Map.groupBy(
	await leer('cleangroup_location_supervisor_rel'),
	(fila) => fila.user_id
);
const autorizados = Map.groupBy(
	await leer('cleangroup_user_authorized_warehouse_rel'),
	(fila) => fila.user_id
);
const lugarOdoo = porId(lugaresOdoo);
const almacenOdoo = porId(almacenes);

const VER = ['view'];
const EDITAR = ['view', 'create', 'edit'];
const ENTERO = ['view', 'create', 'edit', 'delete'];
const ROLES = {
	logistica: {
		nombre: 'logística',
		descripcion: 'Prepara y carga entregas, compra y controla el stock',
		permisos: {
			entregas: [...ENTERO, 'preparar', 'todos'],
			insumos: [...EDITAR, 'importes'],
			compras: [...EDITAR, 'importes'],
			contactos: EDITAR,
			reportes: VER
		}
	},
	encargado: {
		nombre: 'encargado',
		descripcion: 'Carga órdenes para todos los lugares de su sede',
		permisos: { entregas: [...EDITAR, 'todos'], insumos: VER, contactos: VER }
	},
	supervisor: {
		nombre: 'supervisor',
		descripcion: 'Pide y entrega insumos en sus lugares',
		permisos: { entregas: EDITAR }
	},
	rrhh: {
		nombre: 'recursos humanos',
		descripcion: 'Fichas, altas y bajas del personal',
		permisos: { personal: EDITAR, reportes: VER }
	},
	consulta: { nombre: 'consulta', descripcion: 'Solo tareas propias', permisos: {} }
};
const funciones = (id) => {
	const de = [];
	if (tieneGrupo(id, 'base.group_system')) return ['admin'];
	if (tieneGrupo(id, 'cleangroup_operations.group_cleangroup_supply_manager')) de.push('logistica');
	else if (tieneGrupo(id, 'cleangroup_operations.group_cleangroup_supply_order_user')) {
		de.push('encargado');
	} else if (
		tieneGrupo(id, 'cleangroup_operations.group_cleangroup_supply_user') ||
		supervisa.has(id)
	) {
		de.push('supervisor');
	}
	if (tieneGrupo(id, 'hr.group_hr_user')) de.push('rrhh');
	return de.length ? de : ['consulta'];
};
const rolesActuales = new Map(
	(await filas(`select id, nombre from roles`)).map((rol) => [c.clave(rol.nombre), rol.id])
);
const permisos = await filas(`select id, modulo, accion from permisos`);
async function rolPara(partes, todasLasSedes) {
	const nombre =
		partes.map((parte) => ROLES[parte]?.nombre ?? parte).join(' y ') +
		(todasLasSedes && partes[0] !== 'admin' ? ' (todas las sedes)' : '');
	const existente = rolesActuales.get(c.clave(nombre));
	if (existente) return existente;
	const rol = await insertar('roles', {
		nombre,
		descripcion: partes.map((parte) => ROLES[parte].descripcion).join('. ')
	});
	const pedidos = new Set(
		partes.flatMap((parte) =>
			Object.entries(ROLES[parte].permisos).flatMap(([modulo, acciones]) =>
				acciones.map((accion) => `${modulo}.${accion}`)
			)
		)
	);
	if (todasLasSedes) pedidos.add('sedes.view');
	const elegidos = permisos.filter((permiso) => pedidos.has(`${permiso.modulo}.${permiso.accion}`));
	if (elegidos.length) {
		await insertarVarios(
			'roles_permisos',
			elegidos.map((permiso) => ({ rol_id: rol, permiso_id: permiso.id }))
		).catch((error) => {
			throw new Error(`No se pudieron dar los permisos de ${nombre}`, { cause: error });
		});
	}
	rolesActuales.set(c.clave(nombre), rol);
	contar('rol nuevos');
	return rol;
}
const ordenesOdoo = await leer('cleangroup_supply_order');
const usuariosConOrdenes = new Set(
	ordenesOdoo.flatMap((orden) => [orden.supervisor_id, orden.delivery_supervisor_id])
);
const deSistema = new Set(
	(
		await leer(
			'ir_model_data',
			`t.model = 'res.users' and t.module = 'base' and t.name <> 'user_admin'`
		)
	).map((fila) => fila.res_id)
);
const usuariosActuales = await filas(
	`select u.id, u.username, u.empleado_id, e.nombre, e.apellido from usuarios u left join empleados e on e.id = u.empleado_id`
);
const gruposPropios = new Set(
	[...grupos].filter(([xmlid]) => xmlid.startsWith('cleangroup')).map(([, id]) => id)
);
for (const usuario of usuariosOdoo) {
	if (deSistema.has(usuario.id) || usuario.share) continue;
	const actua = supervisa.has(usuario.id) || usuariosConOrdenes.has(usuario.id);
	if (!usuario.active && !actua) continue;
	const login = c.clave(usuario.login);
	const nombre = c.limpiar(socios.get(usuario.partner_id)?.name) || login;
	const previo = usuariosActuales.find(
		(actual) =>
			!conocidos('usuario').has(actual.id) &&
			(actual.username.toLowerCase() === login ||
				(actual.empleado_id && juntar(actual.nombre, actual.apellido) === juntar(nombre)))
	);
	const sedes = new Set(
		[
			...(autorizados.get(usuario.id) ?? []).map((fila) => fila.warehouse_id),
			...(supervisa.get(usuario.id) ?? []).map(
				(fila) => lugarOdoo.get(fila.location_id)?.warehouse_id
			)
		]
			.map((almacen) => almacenOdoo.get(almacen)?.company_id)
			.filter(Boolean)
	);
	const [compania] = sedes;
	const sede_id = de('sede', sedes.size === 1 ? compania : usuario.company_id);
	await vincular(
		'usuario',
		usuario.id,
		() => previo?.id,
		async () => {
			const ficha = empleadosOdoo.find((empleado) => empleado.user_id === usuario.id);
			let empleado_id = de('empleado', ficha?.id);
			if (!empleado_id) {
				const candidatos = await filas(
					`select e.id, e.nombre, e.apellido from empleados e where not exists (select 1 from usuarios u where u.empleado_id = e.id)`
				);
				empleado_id = candidatos.find(
					(empleado) => juntar(empleado.nombre, empleado.apellido) === juntar(nombre)
				)?.id;
			}
			if (
				empleado_id &&
				(await una(`select 1 from usuarios where empleado_id = $1`, [empleado_id]))
			) {
				empleado_id = null;
			}
			empleado_id ??= await insertar('empleados', {
				...c.separarNombre(nombre, false),
				sede_id,
				activo: Boolean(usuario.active)
			});
			if (sede_id) await modificar('empleados', empleado_id, { sede_id });
			let username = login;
			if (usuariosTomados.has(username)) username = `${login}.${opciones.empresa}`;
			while (usuariosTomados.has(username)) username += '1';
			usuariosTomados.add(username);
			const partes = funciones(usuario.id);
			const todas = sedes.size > 1 || (!sede_id && partes[0] !== 'consulta');
			contar(`usuarios con función ${partes.join(' + ')}${todas ? ' en todas las sedes' : ''}`);
			return insertar('usuarios', {
				username,
				password_hash: bcrypt.hashSync(randomBytes(24).toString('hex'), 10),
				rol_id: await rolPara(partes, todas),
				empleado_id,
				activo: Boolean(usuario.active)
			});
		}
	);
}
const responsable = await una(
	`select u.id, u.empleado_id from usuarios u join roles r on r.id = u.rol_id where r.nombre = 'admin' and u.empleado_id is not null order by u.id limit 1`
);
if (!responsable) throw new Error('La empresa no tiene un administrador con empleado');

const lugaresActuales = await filas(`select id, contacto_id, nombre from lugares`);
const nombresLugar = new Map();
const lugarUnico = (contacto, nombre, direccion) => {
	if (!nombresLugar.has(contacto)) {
		nombresLugar.set(
			contacto,
			c.repartidor(lugaresActuales.filter((l) => l.contacto_id === contacto).map((l) => l.nombre))
		);
	}
	const repetido = lugaresOdoo.filter(
		(l) => c.clave(l.name) === c.clave(nombre) && de('contacto', l.partner_id) === contacto
	).length;
	return nombresLugar.get(contacto)(
		(repetido > 1 && direccion ? `${nombre} - ${direccion}` : nombre).slice(0, 115)
	);
};
let sinCliente;
for (const lugar of lugaresOdoo) {
	let contacto_id = de('contacto', lugar.partner_id);
	if (!contacto_id) {
		sinCliente ??=
			(await una(`select id from contactos where razon_social = 'Sin cliente asignado'`))?.id ??
			(await insertar('contactos', { razon_social: 'Sin cliente asignado', es_cliente: true }));
		contacto_id = sinCliente;
		if (!de('lugar', lugar.id)) avisar('lugar sin cliente', lugar.name);
	}
	const nombre = c.limpiar(lugar.name);
	const direccion = c.opcional([lugar.street, lugar.street2].filter(Boolean).join(', '), 200);
	const [latitud, longitud] = c.coordenadas(lugar.latitude, lugar.longitude);
	const id = await vincular(
		'lugar',
		lugar.id,
		() =>
			lugaresActuales.find(
				(actual) =>
					actual.contacto_id === contacto_id &&
					c.clave(actual.nombre) === c.clave(nombre) &&
					!conocidos('lugar').has(actual.id)
			)?.id,
		() =>
			insertar('lugares', {
				contacto_id,
				deposito_id: de('deposito', lugar.warehouse_id),
				nombre: lugarUnico(contacto_id, nombre, direccion),
				direccion,
				localidad: c.opcional(lugar.city, 100),
				provincia:
					c.traducido(provincias.get(lugar.state_id)?.name).replace(/ \(AR\)$/, '') || null,
				latitud,
				longitud,
				activo: lugar.active !== false
			})
	);
	for (const [usuario, asignados] of supervisa) {
		const usuario_id = de('usuario', usuario);
		if (!usuario_id || !asignados.some((fila) => fila.location_id === lugar.id)) continue;
		const { rowCount } = await erp.query(
			`insert into lugar_responsables (lugar_id, usuario_id) values ($1, $2) on conflict do nothing`,
			[id, usuario_id]
		);
		contar('responsables de lugares', rowCount);
	}
}

const { agruparInsumos } = await import('./odoo/grupos.mjs');
const integrantesGrupo = await agruparInsumos({
	leer,
	erp,
	de,
	vincular,
	insertar,
	contar,
	avisar,
	c,
	productos
});

const reglasActuales = new Set(
	(
		await filas(`select insumo_id, deposito_id from reglas_reposicion where insumo_id is not null`)
	).map((regla) => `${regla.insumo_id}-${regla.deposito_id}`)
);
for (const regla of await leer('stock_warehouse_orderpoint', `t.active is not false`)) {
	const insumo_id = de('insumo', regla.product_id);
	const deposito_id = de('deposito', regla.warehouse_id);
	const minimo = Number(regla.product_min_qty);
	if (!insumo_id || !deposito_id || reglasActuales.has(`${insumo_id}-${deposito_id}`)) continue;
	if (!(minimo > 0)) {
		avisar('regla de reposición sin mínimo', regla.name);
		continue;
	}
	reglasActuales.add(`${insumo_id}-${deposito_id}`);
	await insertar('reglas_reposicion', {
		insumo_id,
		deposito_id,
		minimo,
		maximo: Math.max(minimo, Number(regla.product_max_qty) || 0),
		multiplo: Number(regla.qty_multiple) > 0 ? Number(regla.qty_multiple) : 1
	});
	contar('reglas de reposición');
}

const lineasOdoo = Map.groupBy(
	await leer('cleangroup_supply_order_line'),
	(linea) => linea.order_id
);
const numeros = c.numerarOrdenes(
	ordenesOdoo.filter((orden) => !de('orden', orden.id)),
	(await filas(`select numero from ordenes_entrega`)).map((orden) => orden.numero)
);
const costos = new Map(
	(await filas(`select id, costo_unitario from insumos`)).map((i) => [i.id, i.costo_unitario])
);
function lineasDe(orden, estado) {
	const salio = ['preparada', 'en_vehiculo', 'entregada'].includes(estado);
	return (lineasOdoo.get(orden.id) ?? []).flatMap((linea) => {
		const diluido = diluidos.get(linea.product_id);
		const descontado =
			de('insumo', linea.stock_product_id ?? diluido?.componente ?? linea.product_id) ??
			integrantesGrupo.get(linea.substitution_group_id)?.[0];
		const pedido = de('insumo', linea.product_id);
		const cantidad = Number(linea.quantity);
		if (!descontado || !(cantidad > 0)) {
			avisar(cantidad > 0 ? 'renglón sin producto' : 'renglón en cero', orden.name);
			return [];
		}
		const base = Number(linea.stock_quantity) || cantidad * (diluido?.factor ?? 1);
		const factor = Number((base / cantidad).toFixed(4));
		return [
			{
				insumo_id: descontado,
				insumo_pedido_id: pedido && pedido !== descontado ? pedido : null,
				factor: factor > 0 ? factor : 1,
				presentacion_id: de('presentacion', linea.product_id),
				unidad: diluido?.nombre ?? nombreUnidad(linea.uom_id),
				cantidad,
				cantidad_preparada: salio ? cantidad : null,
				cantidad_entregada: estado === 'entregada' ? cantidad : null,
				costo_unitario: estado === 'entregada' ? costos.get(descontado) : null
			}
		];
	});
}
const nuevasLineas = [];
for (const orden of ordenesOdoo) {
	const estado = c.estadoEntrega(orden.state);
	const previa = de('orden', orden.id);
	if (previa) {
		const actual = await una(`select estado, updated_at from ordenes_entrega where id = $1`, [
			previa
		]);
		if (!actual || actual.updated_at || actual.estado === estado) continue;
	}
	const lineas = lineasDe(orden, estado);
	const lugar_id = de('lugar', orden.location_id);
	if (!lineas.length || !lugar_id) {
		avisar('orden sin renglones o sin lugar', orden.name);
		continue;
	}
	const entregada = estado === 'entregada';
	const valores = {
		lugar_id,
		deposito_id: de(
			'deposito',
			orden.warehouse_id ?? lugarOdoo.get(orden.location_id).warehouse_id
		),
		supervisor_id: de('usuario', orden.supervisor_id),
		estado,
		fecha: c.dia(orden.date),
		notas: c.opcional(
			[c.textoPlano(orden.notes), c.textoPlano(orden.delivery_notes)].filter(Boolean).join(' · ')
		),
		recibio: c.opcional(orden.receiver_name) ?? (entregada ? 'Sin registrar' : null),
		entregada_at: entregada ? c.instante(orden.confirmed_date ?? orden.write_date) : null,
		entregada_por: entregada
			? de('usuario', orden.delivery_supervisor_id ?? orden.supervisor_id)
			: null,
		creada_por: de('usuario', orden.create_uid),
		created_at: c.instante(orden.create_date)
	};
	let id = previa;
	if (previa) {
		await modificar('ordenes_entrega', id, valores);
		await erp.query(`delete from orden_entrega_lineas where orden_entrega_id = $1`, [id]);
		contar('orden actualizadas');
	} else {
		id = await insertar('ordenes_entrega', { numero: numeros.get(orden.id), ...valores });
		await anotar('orden', orden.id, id);
		contar(`orden nuevas ${estado}`);
	}
	lineas.forEach((linea, posicion) =>
		nuevasLineas.push({ orden_entrega_id: id, posicion, ...linea })
	);
}
if (nuevasLineas.length) await insertarVarios('orden_entrega_lineas', nuevasLineas);
contar('renglones de órdenes', nuevasLineas.length);

const ubicacion = porId(ubicacionesStock);
const almacenDe = (id) => {
	const lugar = ubicacion.get(id);
	if (!lugar || lugar.usage !== 'internal') return null;
	if (lugar.warehouse_id) return lugar.warehouse_id;
	const camino = String(lugar.parent_path ?? '')
		.split('/')
		.map(Number);
	return almacenes.find((almacen) => camino.includes(almacen.lot_stock_id))?.id ?? null;
};
const existencias = new Map();
for (const quant of await leer('stock_quant')) {
	const almacen = almacenDe(quant.location_id);
	const insumo_id = de('insumo', quant.product_id);
	if (!almacen || !Number(quant.quantity)) continue;
	if (!insumo_id) {
		avisar('stock de un producto no importado', String(quant.product_id));
		continue;
	}
	const llave = `${insumo_id}-${de('deposito', almacen)}`;
	existencias.set(llave, (existencias.get(llave) ?? 0) + Number(quant.quantity));
}
const saldos = async () =>
	new Map(
		(
			await filas(
				`select insumo_id, deposito_id, sum(case when tipo in ('ingreso', 'ajuste_entrada', 'transferencia_entrada') then cantidad else -cantidad end) saldo from movimientos_insumos group by 1, 2`
			)
		).map((fila) => [`${fila.insumo_id}-${fila.deposito_id}`, Number(fila.saldo)])
	);
const usoPropio = await una(
	`select count(*)::int n from movimientos_insumos where motivo not like 'Stock de Odoo%'`
);
const antes = await saldos();
const movimientos = [];
if (usoPropio.n) avisar('stock no ajustado: ya hay movimientos propios', String(usoPropio.n));
else {
	for (const llave of new Set([...existencias.keys(), ...antes.keys()])) {
		const diferencia = Number(((existencias.get(llave) ?? 0) - (antes.get(llave) ?? 0)).toFixed(4));
		if (!diferencia) continue;
		const [insumo_id, deposito_id] = llave.split('-').map(Number);
		if ((existencias.get(llave) ?? 0) < 0) avisar('stock negativo en Odoo', llave);
		movimientos.push({
			insumo_id,
			deposito_id,
			tipo: diferencia > 0 ? 'ajuste_entrada' : 'ajuste_salida',
			cantidad: Math.abs(diferencia),
			empleado_id: responsable.empleado_id,
			usuario_id: responsable.id,
			motivo: antes.size ? 'Stock de Odoo: actualización' : 'Stock de Odoo: saldo inicial'
		});
	}
	if (movimientos.length) await insertarVarios('movimientos_insumos', movimientos);
	contar('movimientos de stock', movimientos.length);
}

const controles = [];
const controlar = (nombre, odooValor, erpValor) =>
	controles.push({ nombre, odoo: odooValor, erp: erpValor, bien: odooValor === erpValor });
const contarErp = async (tabla) => (await una(`select count(*)::int n from ${tabla}`)).n;
const despues = await saldos();
if (!usoPropio.n) {
	const distintos = [...new Set([...existencias.keys(), ...despues.keys()])].filter(
		(llave) => Math.abs((existencias.get(llave) ?? 0) - (despues.get(llave) ?? 0)) > 0.0001
	);
	controlar('stock distinto por insumo y depósito', 0, distintos.length);
}
controlar('lugares vinculados', lugaresOdoo.length, mapas.get('lugar')?.size ?? 0);
controlar('empleados vinculados', empleadosOdoo.length, mapas.get('empleado')?.size ?? 0);
controlar('insumos vinculados', productosImportados.size, mapas.get('insumo')?.size ?? 0);
controlar('órdenes vinculadas', ordenesOdoo.length, mapas.get('orden')?.size ?? 0);
const porEstado = (lista, campo) =>
	JSON.stringify(Object.fromEntries([...lista].map((f) => [f[campo], f.n]).sort()));
controlar(
	'órdenes por estado',
	porEstado(
		[...Map.groupBy(ordenesOdoo, (orden) => c.estadoEntrega(orden.state))].map(([estado, l]) => ({
			estado,
			n: l.length
		})),
		'estado'
	),
	porEstado(
		await filas(
			`select o.estado, count(*)::int n from ordenes_entrega o join importacion.odoo i on i.id = o.id and i.tipo = 'orden' and i.empresa_id = o.empresa_id group by 1`
		),
		'estado'
	)
);
const redondo = (valor) => Number(Number(valor).toFixed(2));
controlar(
	'unidades entregadas',
	redondo(
		ordenesOdoo
			.filter((orden) => orden.state === 'done')
			.flatMap((orden) => lineasOdoo.get(orden.id) ?? [])
			.reduce((total, linea) => total + Number(linea.stock_quantity || linea.quantity), 0)
	),
	redondo(
		(
			await una(
				`select coalesce(sum(l.cantidad_entregada * l.factor), 0) n from orden_entrega_lineas l join importacion.odoo i on i.id = l.orden_entrega_id and i.tipo = 'orden' and i.empresa_id = l.empresa_id`
			)
		).n
	)
);
for (const tabla of ['sedes', 'depositos', 'insumos', 'contactos', 'empleados', 'usuarios']) {
	contar(`total en el sistema: ${tabla}`, await contarErp(tabla));
}

await erp.query('reset role');
controlar('datos de otras empresas sin cambios', huellaAjena, await ajeno());

console.log(`[odoo] ${opciones.aplicar ? 'Aplicado' : 'Simulación'}`);
for (const [nombre, cantidad] of [...conteo].sort(([a], [b]) => a.localeCompare(b))) {
	console.log(`[odoo] ${nombre}: ${cantidad}`);
}
for (const { nombre, bien, odoo: esperado, erp: obtenido } of controles) {
	console.log(`[control] ${bien ? 'OK' : 'DIFIERE'} ${nombre}: ${esperado} / ${obtenido}`);
}
console.log(
	`[odoo] Grupos de acceso propios: ${[...gruposPropios].map((id) => c.traducido(nombresGrupo.get(id)?.name)).join(', ')}`
);
if (opciones.informe) {
	await writeFile(
		opciones.informe,
		[...detalles, ...(await usuariosParaInforme())].join('\n') + '\n',
		{ mode: 0o600 }
	);
}
async function usuariosParaInforme() {
	return (
		await filas(
			`select u.username, r.nombre rol, s.nombre sede from usuarios u left join roles r on r.id = u.rol_id left join empleados e on e.id = u.empleado_id left join sedes s on s.id = e.sede_id where u.empresa_id = $1 order by 1`,
			[empresa.id]
		)
	).map((u) => `usuario: ${u.username} · ${u.rol} · ${u.sede ?? 'sin sede'}`);
}
if (!opciones.aplicar) {
	await erp.query('rollback');
} else {
	await erp.query('commit');
	if (opciones.archivos) await importarArchivos();
}
await Promise.all([odoo.end(), erp.end()]);

async function importarArchivos() {
	const { default: sharp } = await import('sharp');
	const guardar = await almacen();
	const achicar = (contenido, lado, calidad) =>
		sharp(contenido)
			.rotate()
			.resize(lado, lado, { fit: 'inside', withoutEnlargement: true })
			.webp({ quality: calidad })
			.toBuffer();
	const CAMPOS = {
		signature: ['firma_recibe', 'Firma de quien recibió.webp'],
		supervisor_signature: ['firma_entrega', 'Firma de quien entregó.webp'],
		delivery_photo: ['entrega', 'Foto de la entrega.webp']
	};
	const pendientes = (
		await leer(
			'ir_attachment',
			`t.store_fname is not null and ((t.res_model = 'cleangroup.supply.order' and t.res_field in ('signature', 'supervisor_signature', 'delivery_photo')) or (t.res_model in ('product.template', 'product.product') and t.res_field in ('image_1920', 'image_variant_1920')))`
		)
	).filter((adjunto) => !de('archivo', adjunto.id));
	const resultado = { ordenes: 0, insumos: 0, omitidos: 0, errores: 0 };
	const enEmpresa = async (accion) => {
		await erp.query('begin');
		await erp.query(`select set_config('app.empresa_id', $1, true)`, [String(empresa.id)]);
		await erp.query(`set local role conforma_app`);
		try {
			await accion();
			await erp.query('commit');
		} catch (error) {
			await erp.query('rollback');
			throw error;
		}
	};
	const subir = async (entidad, id, contenido, lado, calidad, conMiniatura) => {
		const clave = `e${empresa.id}/${entidad}/${id}-${randomUUID()}.webp`;
		const imagen = await achicar(contenido, lado, calidad);
		await guardar(clave, imagen);
		if (conMiniatura) {
			await guardar(clave.replace(/\.webp$/, '.mini.webp'), await achicar(imagen, 480, 75));
		}
		return { clave, bytes: imagen.length };
	};
	const preparar = async (adjunto) => {
		const contenido = await readFile(path.join(opciones.archivos, adjunto.store_fname));
		if (adjunto.res_model === 'cleangroup.supply.order') {
			const orden = de('orden', adjunto.res_id);
			if (!orden) return null;
			const [categoria, nombre] = CAMPOS[adjunto.res_field];
			const esFoto = categoria === 'entrega';
			const { clave, bytes } = await subir(
				'entrega',
				orden,
				contenido,
				esFoto ? 1600 : 800,
				esFoto ? 82 : 90,
				esFoto
			);
			return async () => {
				const id = await insertar('adjuntos', {
					orden_entrega_id: orden,
					nombre_original: nombre,
					archivo_key: clave,
					mime_type: 'image/webp',
					categoria,
					tamano_bytes: bytes,
					miniatura: esFoto,
					created_at: c.instante(adjunto.create_date)
				});
				await anotar('archivo', adjunto.id, id);
				resultado.ordenes++;
			};
		}
		const variantes =
			adjunto.res_model === 'product.product'
				? [adjunto.res_id]
				: productos.filter((p) => p.product_tmpl_id === adjunto.res_id).map((p) => p.id);
		const cambios = [];
		for (const variante of variantes) {
			const insumo = de('insumo', variante);
			if (!insumo) continue;
			cambios.push([insumo, (await subir('insumo', insumo, contenido, 1600, 82, false)).clave]);
		}
		if (!cambios.length) return null;
		return async () => {
			for (const [insumo, clave] of cambios) {
				await erp.query(`update insumos set imagen_key = $2 where id = $1 and imagen_key is null`, [
					insumo,
					clave
				]);
			}
			await anotar('archivo', adjunto.id, cambios[0][0]);
			resultado.insumos++;
		};
	};
	for (let i = 0; i < pendientes.length; i += 6) {
		const listos = await Promise.allSettled(pendientes.slice(i, i + 6).map(preparar));
		const guardados = listos.flatMap((r) => {
			if (r.status === 'rejected') {
				resultado.errores++;
				return [];
			}
			if (!r.value) resultado.omitidos++;
			return r.value ? [r.value] : [];
		});
		await enEmpresa(async () => {
			for (const guardado of guardados) await guardado();
		});
	}
	for (const [nombre, cantidad] of Object.entries(resultado)) {
		console.log(`[archivos] ${nombre}: ${cantidad}`);
	}
	if (resultado.errores) process.exitCode = 2;
}

async function almacen() {
	const e = process.env;
	if ((e.FILE_STORAGE_PROVIDER || 'local') === 'local') {
		const raiz = path.resolve(e.FILE_UPLOAD_DIR || 'uploads/adjuntos');
		return async (clave, contenido) => {
			await mkdir(path.dirname(path.join(raiz, clave)), { recursive: true });
			await writeFile(path.join(raiz, clave), contenido);
		};
	}
	const { PutObjectCommand, S3Client } = await import('@aws-sdk/client-s3');
	const cliente = new S3Client({
		endpoint: `https://${e.SPACES_REGION}.digitaloceanspaces.com`,
		region: e.SPACES_REGION,
		forcePathStyle: false,
		credentials: {
			accessKeyId: e.SPACES_KEY || e.BUCKET_KEY_ID,
			secretAccessKey: e.SPACES_SECRET || e.BUCKET_KEY
		}
	});
	return (clave, contenido) =>
		cliente.send(
			new PutObjectCommand({
				Bucket: e.SPACES_BUCKET,
				Key: clave,
				Body: contenido,
				ContentType: 'image/webp'
			})
		);
}
