import 'dotenv/config';
import path from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { leerExport } from './manager/export.mjs';

const { values: opciones } = parseArgs({
	options: {
		export: { type: 'string' },
		reload: { type: 'string' },
		empresa: { type: 'string', default: '1' },
		aplicar: { type: 'boolean', default: false }
	}
});

if (!opciones.export) {
	console.error(
		'Uso: node scripts/importar-manager-contabilidad.mjs --export <carpeta> [--reload <reload.sql>] [--empresa 1] [--aplicar]'
	);
	process.exit(1);
}

const TIPOS = {
	1: 'activo',
	2: 'pasivo',
	3: 'patrimonio',
	4: 'ingreso',
	5: 'egreso',
	7: 'orden',
	8: 'orden'
};

const CATEGORIAS = {
	'000235': 'materia_prima',
	'000236': 'insumos',
	'000078': 'insumos',
	'000208': 'insumos',
	'000203': 'servicios',
	'000198': 'servicios',
	'000251': 'servicios',
	'000253': 'servicios',
	'000233': 'servicios',
	'000204': 'fletes',
	'000199': 'mantenimiento',
	'000202': 'mantenimiento',
	'000260': 'mantenimiento',
	'000206': 'servicios_publicos',
	'000207': 'servicios_publicos',
	'000218': 'servicios_publicos',
	'000211': 'alquiler',
	'000217': 'honorarios',
	'000209': 'impuestos',
	'000213': 'impuestos',
	'000200': 'otros',
	'000205': 'otros',
	'000250': 'otros',
	'000216': 'otros',
	'000201': 'otros',
	'000210': 'otros',
	'000197': 'otros',
	'000219': 'otros',
	'000220': 'otros',
	'000252': 'otros'
};

const ROLES = {
	proveedores: '000094',
	deudores: '000021',
	ventas: '000169',
	iva_debito: '000110',
	iva_credito: '000027',
	percepcion_iva: '000029',
	percepcion_iibb: '000038',
	otros_impuestos: '000209',
	retencion_practicada: '000024',
	retencion_ganancias: '000024',
	retencion_iva: '000028',
	retencion_iibb: '000038',
	retencion_suss: '000039',
	valores: '000014',
	valores_electronicos: '000248',
	cheques_rechazados: '000258',
	caja: '000012',
	gastos_bancarios: '000221',
	costo_cheques: '000225',
	ajustes: '000174',
	saldo_inicial: '000007'
};

const CUENTAS_FONDOS = {
	'Banco Credicoop': '000016',
	'Banco Galicia': '000249',
	'Banco BBVA': '000245',
	'Banco Santa Fe': '000254',
	'Banco Nación': '000247',
	'Credicoop CA dólares': '000015',
	'FCI Credicoop': '000057',
	Caja: '000012'
};

const numero = (valor) => (valor ? Number(valor) : 0);
const redondear = (valor) => Math.round(valor * 100) / 100;
const limpiar = (valor) => (valor ?? '').replace(/\s+/g, ' ').trim();
const RAIZ = '000000';

function repartir(partes, neto) {
	const total = partes.reduce((s, p) => s + p.importe, 0);
	if (total <= 0 || neto <= 0) return [];
	const repartidas = partes
		.map((p) => ({ ...p, importe: redondear((p.importe * neto) / total) }))
		.filter((p) => p.importe > 0)
		.sort((a, b) => b.importe - a.importe);
	const diferencia = redondear(neto - repartidas.reduce((s, p) => s + p.importe, 0));
	if (repartidas.length) repartidas[0].importe = redondear(repartidas[0].importe + diferencia);
	return repartidas;
}

const tabla = leerExport(
	opciones.export,
	opciones.reload ?? path.join(path.dirname(opciones.export), 'reload.sql')
);
const plan = tabla('cont_plan_cuentas').filter((c) => c.cod_cuenta !== RAIZ);
const codigoPorArbol = new Map(plan.map((c) => [c.cod_treeview, c.cod_cuenta]));

const articulos = new Map();
for (const r of tabla('comp_cpbtes_acreed_asient')) {
	if (r.concepto_origen !== 'Articulo') continue;
	const cuentas = articulos.get(r.nro_transaccion) ?? new Map();
	const importe = numero(r.importe_debe) - numero(r.importe_haber);
	cuentas.set(r.cod_cuenta, (cuentas.get(r.cod_cuenta) ?? 0) + importe);
	articulos.set(r.nro_transaccion, cuentas);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const cliente = await pool.connect();
try {
	await cliente.query('begin');
	await cliente.query(`select set_config('app.empresa_id', $1, true)`, [opciones.empresa]);

	const ids = new Map(
		(await cliente.query('select id, codigo from cuentas_contables')).rows.map((r) => [
			r.codigo,
			r.id
		])
	);
	let cuentasNuevas = 0;
	for (const c of [...plan].sort((a, b) => Number(a.nivel) - Number(b.nivel))) {
		if (ids.has(c.cod_cuenta)) continue;
		const { rows } = await cliente.query(
			`insert into cuentas_contables (codigo, nombre, tipo, padre_id, orden, imputable, categoria)
			 values ($1, $2, $3, $4, $5, $6, $7) returning id`,
			[
				c.cod_cuenta,
				limpiar(c.descripcion),
				TIPOS[c.cod_treeview[0]] ?? 'orden',
				ids.get(codigoPorArbol.get(c.padre)) ?? null,
				c.cod_treeview,
				c.imputa_sn === 'S',
				CATEGORIAS[c.cod_cuenta] ?? null
			]
		);
		ids.set(c.cod_cuenta, rows[0].id);
		cuentasNuevas++;
	}

	for (const [rol, codigo] of Object.entries(ROLES)) {
		if (!ids.has(codigo)) {
			console.warn(`Sin cuenta ${codigo} para ${rol}`);
			continue;
		}
		await cliente.query(
			`insert into cuentas_automaticas (rol, cuenta_contable_id) values ($1, $2)
			 on conflict (empresa_id, rol) do nothing`,
			[rol, ids.get(codigo)]
		);
	}

	const { rows: fondos } = await cliente.query(
		'select id, nombre from cuentas_fondos where cuenta_contable_id is null order by id'
	);
	for (const fondo of fondos) {
		const cuenta = ids.get(CUENTAS_FONDOS[fondo.nombre]);
		if (!cuenta) {
			console.warn(`${fondo.nombre}: queda sin cuenta contable`);
			continue;
		}
		await cliente.query('update cuentas_fondos set cuenta_contable_id = $1 where id = $2', [
			cuenta,
			fondo.id
		]);
	}

	const { rows: comprobantes } = await cliente.query(`
		select c.id, substring(c.origen_externo from 'manager:cpbte:(.*)') transaccion, c.categoria,
			(c.neto_gravado + c.no_gravado + c.exento)::float8 neto
		from comprobantes_compra c
		where c.origen_externo like 'manager:cpbte:%'
			and not exists (select 1 from comprobante_compra_cuentas i where i.comprobante_id = c.id)`);
	const imputaciones = [];
	const categorias = [];
	const sinCuenta = [];
	for (const c of comprobantes) {
		const cuentas = [...(articulos.get(c.transaccion) ?? [])];
		const signo = Math.sign(cuentas.reduce((s, [, importe]) => s + importe, 0)) || 1;
		const partes = repartir(
			cuentas
				.map(([codigo, importe]) => ({ codigo, importe: signo * importe }))
				.filter((p) => p.importe > 0 && ids.has(p.codigo)),
			c.neto
		);
		if (!partes.length) {
			if (c.neto > 0) sinCuenta.push(c.transaccion);
			continue;
		}
		for (const p of partes) imputaciones.push([c.id, ids.get(p.codigo), p.importe]);
		const categoria = CATEGORIAS[partes[0].codigo];
		if (c.categoria === 'otros' && categoria && categoria !== 'otros') {
			categorias.push([c.id, categoria]);
		}
	}
	const columna = (filas, i) => filas.map((f) => f[i]);
	await cliente.query(
		`insert into comprobante_compra_cuentas (comprobante_id, cuenta_contable_id, importe)
		 select * from unnest($1::int[], $2::int[], $3::numeric[])`,
		[0, 1, 2].map((i) => columna(imputaciones, i))
	);
	await cliente.query(
		`update comprobantes_compra c set categoria = d.categoria
		 from unnest($1::int[], $2::text[]) d(id, categoria) where c.id = d.id`,
		[0, 1].map((i) => columna(categorias, i))
	);

	console.log({
		cuentasNuevas,
		comprobantes: comprobantes.length,
		imputaciones: imputaciones.length,
		categoriasCorregidas: categorias.length,
		sinCuenta: sinCuenta.length,
		ejemplosSinCuenta: sinCuenta.slice(0, 5)
	});
	await cliente.query(opciones.aplicar ? 'commit' : 'rollback');
	console.log(opciones.aplicar ? 'Aplicado.' : 'Prueba: no se guardó nada. Usá --aplicar.');
} catch (error) {
	await cliente.query('rollback');
	throw error;
} finally {
	cliente.release();
	await pool.end();
}
