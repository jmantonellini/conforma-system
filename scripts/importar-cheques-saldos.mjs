import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import pg from 'pg';
import * as XLSX from 'xlsx';

const { values: opciones } = parseArgs({
	options: {
		cheques: { type: 'string' },
		config: { type: 'string' },
		revision: { type: 'string' },
		aplicar: { type: 'boolean', default: false }
	}
});

if (!opciones.cheques || !opciones.config) {
	console.error(
		'Uso: node scripts/importar-cheques-saldos.mjs --cheques <planilla.xlsx> --config <config.json> [--revision revision.xlsx] [--aplicar]'
	);
	process.exit(1);
}

const config = JSON.parse(readFileSync(opciones.config, 'utf8'));
const CORTE = config.corte;
const SALDO_INICIAL = 'Saldo inicial';
const MESES = {
	ene: 1,
	feb: 2,
	mar: 3,
	abr: 4,
	may: 5,
	jun: 6,
	jul: 7,
	ago: 8,
	sep: 9,
	set: 9,
	oct: 10,
	nov: 11,
	dic: 12
};

const redondear = (valor) => Math.round(valor * 100) / 100;
const sinCeros = (numero) => String(numero).replace(/^0+/, '');
const normalizar = (texto) =>
	String(texto ?? '')
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
const fechaArgentina = (valor) => new Date(`${valor}T12:00:00-03:00`);
const dos = (n) => String(n).padStart(2, '0');
const iso = (anio, mes, dia) => `${anio}-${dos(mes)}-${dos(dia)}`;
const formatearOP = (numero) => `OP-${String(numero).padStart(5, '0')}`;
const describirCheque = (c) => `${c.electronico ? 'E-cheq' : 'Cheque'} ${c.banco} N° ${c.numero}`;

function mesDeHoja(nombre) {
	const texto = normalizar(nombre);
	const anio = texto.match(/(20\d{2})/)?.[1];
	const mes = Object.entries(MESES).find(([prefijo]) => texto.startsWith(prefijo))?.[1];
	return anio && mes ? { anio: Number(anio), mes } : null;
}

function leerFecha(valor) {
	if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
		const d = new Date(valor.getTime() + 12 * 3600 * 1000);
		return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
	}
	const texto = String(valor ?? '').trim();
	let m = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (m) return { anio: +m[1], mes: +m[2], dia: +m[3] };
	m = texto.match(/^(\d{1,2})\/(\d{1,2})\/?(\d{4})$/);
	if (m) return { anio: +m[3], mes: +m[2], dia: +m[1] };
	m = texto.match(/^(\d{1,2})\/(\d{2})(\d{4})$/);
	if (m) return { anio: +m[3], mes: +m[2], dia: +m[1] };
	return null;
}

function leerPlanilla(archivo) {
	const libro = XLSX.read(readFileSync(archivo), { type: 'buffer', cellDates: true });
	const corte = CORTE.slice(0, 7);
	const cheques = [];
	const avisos = [];
	for (const nombre of libro.SheetNames) {
		const mes = mesDeHoja(nombre);
		if (!mes || `${mes.anio}-${dos(mes.mes)}` <= corte) continue;
		const filas = XLSX.utils.sheet_to_json(libro.Sheets[nombre], {
			header: 1,
			raw: true,
			defval: null
		});
		const inicio = filas.findIndex((fila) => fila.some((c) => /cheque/.test(normalizar(c))));
		if (inicio < 0) continue;
		const cab = filas[inicio].map(normalizar);
		const col = (patron) => cab.findIndex((c) => patron.test(c));
		const iNumero = col(/cheque/);
		const iCobro = col(/cobro/);
		const iEmision = col(/emision/);
		const iNombre = col(/denominacion/);
		const bancos = cab.flatMap((c, i) => (/banco|echeq/.test(c) ? [i] : []));
		for (const [indice, fila] of filas.slice(inicio + 1).entries()) {
			const numero = String(fila[iNumero] ?? '').trim();
			const nombreCheque = String(fila[iNombre] ?? '').trim();
			if (!numero || !nombreCheque) continue;
			const columna = bancos.find((i) => typeof fila[i] === 'number' && fila[i] > 0);
			if (columna === undefined) {
				avisos.push(`${nombre} fila ${inicio + indice + 2}: cheque ${numero} sin importe`);
				continue;
			}
			const observaciones = fila
				.slice(Math.max(...bancos) + 1)
				.filter((c) => typeof c === 'string' && c.trim())
				.join(' ')
				.trim();
			const crudoCobro = leerFecha(fila[iCobro]);
			let cobro = crudoCobro ? iso(crudoCobro.anio, crudoCobro.mes, crudoCobro.dia) : null;
			if (!crudoCobro || crudoCobro.mes !== mes.mes || crudoCobro.anio !== mes.anio) {
				const dia = crudoCobro?.dia ?? 1;
				const corregida = iso(mes.anio, mes.mes, dia);
				avisos.push(
					`${nombre}: cheque ${numero} con fecha de cobro "${fila[iCobro] instanceof Date ? cobro : fila[iCobro]}", se toma ${corregida}`
				);
				cobro = corregida;
			}
			const emision = leerFecha(fila[iEmision]);
			cheques.push({
				hoja: nombre,
				fila: inicio + indice + 2,
				numero,
				clave: sinCeros(numero),
				cobro,
				emision: emision ? iso(emision.anio, emision.mes, emision.dia) : null,
				nombre: nombreCheque,
				importe: redondear(fila[columna]),
				columna: cab[columna],
				observaciones
			});
		}
	}
	return { cheques, avisos };
}

async function datosSistema(pool) {
	const [cuentas, medios, existentes, saldos, transferencias] = await Promise.all([
		pool.query('select id, nombre, tipo, moneda, banco from cuentas_fondos'),
		pool.query(`
			select m.id, m.importe, m.detalle, o.id as orden_id, o.numero as orden, o.fecha, o.proveedor_id,
				coalesce(c.razon_social, '') as proveedor
			from orden_pago_medios m
			join ordenes_pago o on o.id = m.orden_pago_id
			left join proveedores p on p.id = o.proveedor_id
			left join contactos c on c.id = p.contacto_id
			where m.tipo = 'cheque_propio' and m.cheque_id is null`),
		pool.query(
			`select cuenta_id, ltrim(numero, '0') as clave, electronico from cheques where tipo = 'propio'`
		),
		pool.query(
			`select cuenta_id from movimientos_fondos where tipo = 'ajuste' and descripcion = $1`,
			[SALDO_INICIAL]
		),
		pool.query(
			`
			select m.id, m.tipo, m.importe, m.detalle, o.id as orden_id, o.numero as orden, o.fecha,
				coalesce(c.razon_social, '') as proveedor
			from orden_pago_medios m
			join ordenes_pago o on o.id = m.orden_pago_id
			left join proveedores p on p.id = o.proveedor_id
			left join contactos c on c.id = p.contacto_id
			where m.tipo in ('transferencia', 'efectivo') and m.cuenta_id is null and o.fecha > $1`,
			[fechaArgentina(CORTE)]
		)
	]);
	return {
		cuentas: cuentas.rows,
		medios: medios.rows,
		existentes: existentes.rows,
		conSaldo: new Set(saldos.rows.map((r) => r.cuenta_id)),
		transferencias: transferencias.rows
	};
}

function armarPlan(planilla, sistema) {
	const cuentaPorNombre = new Map(sistema.cuentas.map((c) => [c.nombre, c]));
	const nuevas = (config.cuentas ?? []).filter((c) => !cuentaPorNombre.has(c.nombre));
	for (const c of nuevas) cuentaPorNombre.set(c.nombre, { ...c, id: null });
	const cuenta = (nombre) => {
		const encontrada = cuentaPorNombre.get(nombre);
		if (!encontrada) throw new Error(`No existe la cuenta "${nombre}" (revisá el config)`);
		return encontrada;
	};

	const saldos = Object.entries(config.saldos ?? {}).flatMap(([nombre, saldo]) => {
		const c = cuenta(nombre);
		if (c.id && sistema.conSaldo.has(c.id)) return [];
		return [{ cuenta: nombre, saldo: redondear(saldo) }];
	});

	const columnas = Object.fromEntries(
		Object.entries(config.columnasCheques).map(([columna, destino]) => [
			normalizar(columna),
			destino
		])
	);
	const yaCargados = new Set(sistema.existentes.map((c) => `${c.cuenta_id}|${c.clave}`));
	const mediosPorNumero = new Map();
	for (const medio of sistema.medios) {
		const numero = medio.detalle?.match(/N° (\d+)/)?.[1];
		if (numero) mediosPorNumero.set(sinCeros(numero), medio);
	}

	const cheques = [];
	const fuera = [];
	const diferencias = [];
	for (const c of planilla.cheques) {
		const pendienteAlCorte = c.emision && c.emision <= CORTE && c.cobro > CORTE;
		const emitidoDespues = (!c.emision || c.emision > CORTE) && c.cobro > CORTE;
		if (!pendienteAlCorte && !emitidoDespues) {
			fuera.push(c);
			continue;
		}
		const destino = columnas[c.columna];
		if (!destino) throw new Error(`La columna "${c.columna}" no está en columnasCheques`);
		const cta = cuenta(destino.cuenta);
		if (cta.id && yaCargados.has(`${cta.id}|${c.clave}`)) continue;
		const medio = mediosPorNumero.get(c.clave);
		if (medio) mediosPorNumero.delete(c.clave);
		if (medio && Math.abs(Number(medio.importe) - c.importe) >= 0.01) {
			diferencias.push({ ...c, importe_manager: Number(medio.importe), orden: medio.orden });
		}
		cheques.push({
			...c,
			cuenta: destino.cuenta,
			banco: cta.banco || cta.nombre,
			electronico: !!destino.electronico,
			importe: medio ? Number(medio.importe) : c.importe,
			emision: c.emision ?? (medio ? medio.fecha.toISOString().slice(0, 10) : c.cobro),
			caducado: /caducad/i.test(c.observaciones),
			medio
		});
	}
	const sinPlanilla = [...mediosPorNumero.values()].filter((m) => m.fecha > fechaArgentina(CORTE));

	const transferencias = [];
	const sinCuenta = [];
	for (const t of sistema.transferencias) {
		const prefijo = String(t.detalle ?? '')
			.split(' · ')[0]
			.trim();
		const destino = config.mediosManager?.[prefijo];
		if (!destino) {
			sinCuenta.push({ ...t, prefijo });
			continue;
		}
		transferencias.push({ ...t, cuenta: destino });
	}

	return {
		nuevas,
		saldos,
		cheques,
		fuera,
		diferencias,
		sinPlanilla,
		transferencias,
		sinCuenta,
		avisos: planilla.avisos
	};
}

function resumen(plan) {
	const suma = (lista) => redondear(lista.reduce((s, c) => s + Number(c.importe), 0));
	const pendientes = plan.cheques.filter((c) => c.emision <= CORTE);
	return {
		'Cuentas nuevas': plan.nuevas.map((c) => c.nombre).join(', ') || 'ninguna',
		[`Saldos iniciales al ${CORTE}`]: plan.saldos.length,
		[`Cheques pendientes al ${CORTE}`]: `${pendientes.length} por ${suma(pendientes)}`,
		'Cheques emitidos después': `${plan.cheques.length - pendientes.length} por ${suma(plan.cheques) - suma(pendientes)}`,
		'Cheques con orden de pago de Manager': plan.cheques.filter((c) => c.medio).length,
		'Cheques sin factura (otro egreso)': plan.cheques.filter((c) => !c.medio).length,
		'Cheques caducados': plan.cheques.filter((c) => c.caducado).length,
		'Importe distinto entre planilla y Manager': plan.diferencias.length,
		'Cheques de Manager que no están en la planilla': plan.sinPlanilla.length,
		'Pagos de Manager asignados a una cuenta': plan.transferencias.length,
		'Pagos de Manager sin cuenta conocida': plan.sinCuenta.length,
		'Avisos de la planilla': plan.avisos.length
	};
}

function escribirRevision(plan, archivo) {
	const libro = XLSX.utils.book_new();
	const hoja = (nombre, filas) =>
		XLSX.utils.book_append_sheet(
			libro,
			XLSX.utils.json_to_sheet(filas.length ? filas : [{}]),
			nombre
		);
	hoja(
		'Resumen',
		Object.entries(resumen(plan)).map(([Concepto, Valor]) => ({ Concepto, Valor }))
	);
	hoja(
		'Saldos',
		plan.saldos.map((s) => ({ Cuenta: s.cuenta, Fecha: CORTE, Saldo: s.saldo }))
	);
	hoja(
		'Cheques',
		plan.cheques.map((c) => ({
			Hoja: c.hoja,
			Numero: c.numero,
			Cuenta: c.cuenta,
			Echeq: c.electronico ? 'Sí' : 'No',
			Emision: c.emision,
			Cobro: c.cobro,
			Beneficiario: c.nombre,
			Importe: c.importe,
			'Orden de pago': c.medio ? formatearOP(c.medio.orden) : '',
			Proveedor: c.medio?.proveedor ?? '',
			Estado: c.caducado ? 'caducado' : 'emitido',
			Observaciones: c.observaciones
		}))
	);
	hoja(
		'Diferencias',
		plan.diferencias.map((c) => ({
			Numero: c.numero,
			Beneficiario: c.nombre,
			'Importe planilla': c.importe,
			'Importe Manager': c.importe_manager,
			'Orden de pago': formatearOP(c.orden)
		}))
	);
	hoja(
		'Pagos sin cuenta',
		plan.sinCuenta.map((t) => ({
			'Orden de pago': formatearOP(t.orden),
			Fecha: t.fecha.toISOString().slice(0, 10),
			Proveedor: t.proveedor,
			Medio: t.tipo,
			Detalle: t.detalle,
			Importe: Number(t.importe)
		}))
	);
	hoja(
		'Solo en Manager',
		plan.sinPlanilla.map((m) => ({
			'Orden de pago': formatearOP(m.orden),
			Fecha: m.fecha.toISOString().slice(0, 10),
			Proveedor: m.proveedor,
			Detalle: m.detalle,
			Importe: Number(m.importe)
		}))
	);
	hoja(
		'Avisos',
		plan.avisos.map((Aviso) => ({ Aviso }))
	);
	XLSX.writeFile(libro, archivo);
}

async function aplicar(pool, plan) {
	const cliente = await pool.connect();
	const insertar = async (tabla, datos) => {
		const columnas = Object.keys(datos);
		const { rows } = await cliente.query(
			`insert into ${tabla} (${columnas.join(', ')}) values (${columnas.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
			Object.values(datos)
		);
		return rows[0].id;
	};
	try {
		await cliente.query('begin');
		const ids = new Map(
			(await cliente.query('select id, nombre, tipo from cuentas_fondos')).rows.map((c) => [
				c.nombre,
				c
			])
		);
		for (const c of plan.nuevas) {
			const id = await insertar('cuentas_fondos', {
				nombre: c.nombre,
				tipo: c.tipo,
				moneda: c.moneda,
				banco: c.banco ?? null,
				numero: c.numero ?? null
			});
			ids.set(c.nombre, { id, nombre: c.nombre, tipo: c.tipo });
		}
		const cuentaId = (nombre) => ids.get(nombre).id;
		const conciliadoPorTipo = (nombre) => ids.get(nombre).tipo === 'caja';

		for (const s of plan.saldos) {
			if (!s.saldo) continue;
			const fecha = fechaArgentina(CORTE);
			await insertar('movimientos_fondos', {
				cuenta_id: cuentaId(s.cuenta),
				fecha,
				importe: s.saldo,
				tipo: 'ajuste',
				descripcion: SALDO_INICIAL,
				conciliado: true,
				fecha_conciliacion: fecha
			});
		}

		for (const c of plan.cheques) {
			const cuenta = cuentaId(c.cuenta);
			const emision = fechaArgentina(c.emision);
			const pago = fechaArgentina(c.cobro);
			const chequeId = await insertar('cheques', {
				tipo: 'propio',
				electronico: c.electronico,
				banco: c.banco,
				numero: c.numero,
				librador: config.librador ?? null,
				fecha_emision: emision,
				fecha_pago: pago,
				importe: c.importe,
				moneda: 'ARS',
				estado: c.caducado ? 'caducado' : 'emitido',
				fecha_estado: c.caducado ? pago : emision,
				orden_pago_id: c.medio?.orden_id ?? null,
				proveedor_id: c.medio?.proveedor_id ?? null,
				cuenta_id: cuenta,
				observaciones: c.medio ? c.observaciones || null : c.nombre
			});
			if (c.medio) {
				await cliente.query(
					'update orden_pago_medios set cheque_id = $1, cuenta_id = $2, detalle = $3 where id = $4',
					[chequeId, cuenta, describirCheque(c), c.medio.id]
				);
			}
			if (c.caducado) continue;
			await insertar('movimientos_fondos', {
				cuenta_id: cuenta,
				fecha: pago,
				importe: -c.importe,
				tipo: c.medio ? 'pago' : 'egreso',
				descripcion: c.medio
					? `${describirCheque(c)} · ${formatearOP(c.medio.orden)} · ${c.medio.proveedor}`
					: `${describirCheque(c)} · ${c.nombre}`,
				orden_pago_id: c.medio?.orden_id ?? null,
				cheque_id: chequeId,
				conciliado: false
			});
		}

		for (const t of plan.transferencias) {
			const cuenta = cuentaId(t.cuenta);
			const conciliado = conciliadoPorTipo(t.cuenta);
			await cliente.query('update orden_pago_medios set cuenta_id = $1 where id = $2', [
				cuenta,
				t.id
			]);
			await insertar('movimientos_fondos', {
				cuenta_id: cuenta,
				fecha: t.fecha,
				importe: -Number(t.importe),
				tipo: 'pago',
				descripcion: `${t.tipo === 'efectivo' ? 'Efectivo' : 'Transferencia'} · ${formatearOP(t.orden)} · ${t.proveedor}`,
				orden_pago_id: t.orden_id,
				conciliado,
				fecha_conciliacion: conciliado ? t.fecha : null
			});
		}
		await cliente.query('commit');
	} catch (error) {
		await cliente.query('rollback');
		throw error;
	} finally {
		cliente.release();
	}
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL es obligatorio');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
	const plan = armarPlan(leerPlanilla(opciones.cheques), await datosSistema(pool));
	const revision = opciones.revision ?? `revision-cheques-saldos-${CORTE}.xlsx`;
	escribirRevision(plan, revision);
	for (const [concepto, valor] of Object.entries(resumen(plan))) {
		console.log(`[cheques] ${concepto}: ${valor}`);
	}
	console.log(`[cheques] Revisión en ${revision}`);
	if (opciones.aplicar) {
		await aplicar(pool, plan);
		console.log('[cheques] Carga aplicada.');
	} else {
		console.log('[cheques] Prueba sin cambios. Agregá --aplicar para cargar.');
	}
} catch (error) {
	console.error(`[cheques] ${error.stack ?? error.message}`);
	process.exitCode = 1;
} finally {
	await pool.end();
}
