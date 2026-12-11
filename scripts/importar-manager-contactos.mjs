import 'dotenv/config';
import path from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import * as XLSX from 'xlsx';
import { leerExport } from './manager/export.mjs';

const { values: opciones } = parseArgs({
	options: {
		export: { type: 'string' },
		reload: { type: 'string' },
		revision: { type: 'string' },
		aplicar: { type: 'boolean', default: false }
	}
});

if (!opciones.export) {
	console.error(
		'Uso: node scripts/importar-manager-contactos.mjs --export <carpeta> [--reload <reload.sql>] [--revision revision.xlsx] [--aplicar]'
	);
	process.exit(1);
}

const HOY = new Date().toISOString().slice(0, 10);
const DESDE_ACTIVOS = `${Number(HOY.slice(0, 4)) - 3}${HOY.slice(4)}`;

const CONDICION_IVA = {
	RI: 'responsable_inscripto',
	MNT: 'monotributo',
	EX: 'exento',
	CF: 'consumidor_final',
	NR: 'no_inscripto'
};

const PROVINCIAS = {
	BAI: 'Buenos Aires',
	CAT: 'Catamarca',
	CBA: 'Córdoba',
	CFE: 'CABA',
	CHA: 'Chaco',
	CHU: 'Chubut',
	COR: 'Corrientes',
	ERI: 'Entre Ríos',
	FOR: 'Formosa',
	JUJ: 'Jujuy',
	LPA: 'La Pampa',
	LRI: 'La Rioja',
	MEN: 'Mendoza',
	MIS: 'Misiones',
	NEU: 'Neuquén',
	RNE: 'Río Negro',
	SAL: 'Salta',
	SCR: 'Santa Cruz',
	SDE: 'Santiago del Estero',
	SFE: 'Santa Fe',
	SJU: 'San Juan',
	SLU: 'San Luis',
	TDF: 'Tierra del Fuego',
	TUC: 'Tucumán'
};

const PAISES = {
	ALE: 'Germany',
	BRA: 'Brazil',
	CHI: 'China',
	EEU: 'United States',
	FRA: 'France',
	MEX: 'Mexico'
};

const CAMPOS_CONTACTO = [
	'cuit',
	'condicion_iva',
	'email',
	'telefono',
	'dni',
	'nombre',
	'apellido',
	'calle',
	'ciudad',
	'provincia',
	'codigo_postal',
	'pais'
];

const digitos = (valor) => (valor ?? '').replace(/\D/g, '');
const limpiar = (valor) => (valor ?? '').replace(/\s+/g, ' ').trim();
const vacio = (valor) => valor === null || valor === undefined || String(valor).trim() === '';

function normalizarNombre(valor) {
	return limpiar(valor)
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toUpperCase()
		.replace(
			/\b(S\.?\s?A\.?\s?S\.?|S\.?\s?R\.?\s?L\.?|S\.?\s?A\.?|SOCIEDAD ANONIMA|HNOS|HERMANOS)\b/g,
			''
		)
		.replace(/[^A-Z0-9]/g, '');
}

function direccionUtil(valor) {
	const texto = limpiar(valor);
	if (!texto || /^(NO SE REG|S\/?D\b|SIN DATO|-+$|\.+$)/i.test(texto)) return null;
	return texto;
}

function emailUtil(valor) {
	const texto = limpiar(valor).toLowerCase();
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto) ? texto : null;
}

function cuitUtil(valor) {
	const cuit = digitos(valor);
	if (cuit.length !== 11) return null;
	const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
	const suma = pesos.reduce((s, p, i) => s + p * Number(cuit[i]), 0);
	const verificador = (11 - (suma % 11)) % 11;
	return verificador === 10 || verificador !== Number(cuit[10]) ? null : cuit;
}

function primero(filas, obtener) {
	for (const fila of filas) {
		const valor = obtener(fila);
		if (!vacio(valor)) return valor;
	}
	return null;
}

function agruparPorCuit(filas, clave) {
	const grupos = new Map();
	for (const fila of filas) {
		const cuit = cuitUtil(fila.cuit);
		const id = cuit ?? `sin-cuit-${fila[clave]}`;
		const grupo = grupos.get(id) ?? [];
		grupo.push(fila);
		grupos.set(id, grupo);
	}
	for (const grupo of grupos.values()) {
		grupo.sort(
			(a, b) =>
				Number(b.activo_sn === 'S') - Number(a.activo_sn === 'S') ||
				(b.fecha_ult_modif ?? '').localeCompare(a.fecha_ult_modif ?? '')
		);
	}
	return [...grupos.values()];
}

function datosManager(grupo, ciudades) {
	const ciudad = (fila) => ciudades.get(fila.localidad);
	const provincia = primero(grupo, (f) => PROVINCIAS[f.provincia]);
	const pais = primero(grupo, (f) => PAISES[f.provincia]);
	const nombre = primero(grupo, (f) =>
		limpiar(f.apellido) && limpiar(f.apellido) !== limpiar(f.razon_social)
			? limpiar(f.nombre)
			: null
	);
	return {
		cuit: primero(grupo, (f) => cuitUtil(f.cuit)),
		condicion_iva: primero(grupo, (f) => CONDICION_IVA[f.situacioniva]),
		email: primero(grupo, (f) => emailUtil(f.email)),
		telefono: primero(grupo, (f) => limpiar(f.telefono) || limpiar(f.tel_celular)),
		dni: primero(grupo, (f) => (f.cod_tipo_documento === 'DNI' ? digitos(f.nro_documento) : null)),
		nombre,
		apellido: nombre ? primero(grupo, (f) => limpiar(f.apellido)) : null,
		calle: primero(grupo, (f) => direccionUtil(f.direccion)),
		ciudad: pais ? null : primero(grupo, (f) => direccionUtil(ciudad(f)?.descripcion)),
		provincia,
		codigo_postal: pais ? null : primero(grupo, (f) => limpiar(ciudad(f)?.cod_postal)),
		pais: pais ?? (provincia ? 'Argentina' : null)
	};
}

async function datosSistema(pool) {
	const [contactos, proveedores, regimenes] = await Promise.all([
		pool.query(
			`select id, razon_social, historico, es_cliente, ${CAMPOS_CONTACTO.join(', ')} from contactos order by historico, id`
		),
		pool.query(
			`select id, contacto_id, codigo, regimen_ganancias, condiciones_pago from proveedores`
		),
		pool.query(`select codigo from regimenes_retencion where activo`)
	]);
	return {
		contactos: contactos.rows,
		proveedores: proveedores.rows,
		regimenes: new Set(regimenes.rows.map((r) => r.codigo))
	};
}

function armarPlan(tabla, sistema) {
	const ciudades = new Map(tabla('ciudades').map((c) => [c.codigo, c]));
	const avisos = [];
	const contactos = sistema.contactos.map((c) => ({ ...c, cambios: {}, origen: [] }));
	const porCuit = new Map();
	const porNombre = new Map();
	const indexar = (c) => {
		const cuit = cuitUtil(c.cuit) ?? cuitUtil(c.cambios.cuit);
		if (cuit && !porCuit.has(cuit)) porCuit.set(cuit, c);
		const nombre = normalizarNombre(c.razon_social);
		if (nombre) {
			const lista = porNombre.get(nombre) ?? [];
			lista.push(c);
			porNombre.set(nombre, lista);
		}
	};
	contactos.forEach(indexar);
	const nuevos = [];

	const ubicar = (razonSocial, cuit) => {
		if (cuit && porCuit.has(cuit)) return { contacto: porCuit.get(cuit), por: 'CUIT' };
		const clave = normalizarNombre(razonSocial);
		const exacto = (c) =>
			limpiar(c.razon_social).toUpperCase() === limpiar(razonSocial).toUpperCase();
		const candidatos = (porNombre.get(clave) ?? []).filter((c) => clave.length >= 6 || exacto(c));
		const libres = candidatos.filter((c) => !cuitUtil(c.cuit) || !cuit);
		if (libres.length > 1) {
			const elegido = libres.find((c) => c.id) ?? libres[0];
			avisos.push(
				`${razonSocial}: ${libres.length} contactos con el mismo nombre, se usa el ${elegido.id ?? 'nuevo'}`
			);
			return { contacto: elegido, por: 'nombre' };
		}
		if (libres.length === 1) return { contacto: libres[0], por: 'nombre' };
		return null;
	};

	const completar = (contacto, datos) => {
		for (const campo of CAMPOS_CONTACTO) {
			const valor = datos[campo];
			if (vacio(valor) || !vacio(contacto[campo]) || !vacio(contacto.cambios[campo])) continue;
			if (campo === 'cuit' && porCuit.has(valor) && porCuit.get(valor) !== contacto) continue;
			if (campo === 'pais' && contacto.id && valor === 'Argentina') continue;
			contacto.cambios[campo] = valor;
			if (campo === 'cuit') porCuit.set(valor, contacto);
		}
	};

	const crear = (razonSocial, datos, extra) => {
		const contacto = {
			id: null,
			razon_social: razonSocial,
			historico: false,
			es_cliente: false,
			...Object.fromEntries(CAMPOS_CONTACTO.map((c) => [c, null])),
			cambios: {},
			origen: [],
			nuevo: { activo: true, ...extra }
		};
		completar(contacto, datos);
		indexar(contacto);
		nuevos.push(contacto);
		return contacto;
	};

	const filasClientes = [];
	const coincidenciasNombre = [];
	for (const grupo of agruparPorCuit(tabla('clientes'), 'codigo')) {
		const principal = grupo[0];
		const razonSocial = limpiar(principal.razon_social);
		const datos = datosManager(grupo, ciudades);
		const codigos = grupo.map((f) => f.codigo).join(', ');
		if (grupo.length > 1) {
			avisos.push(
				`Cliente ${razonSocial}: ${grupo.length} fichas en Manager (${codigos}), se unen`
			);
		}
		const activo = grupo.some((f) => f.activo_sn === 'S');
		const encontrado = ubicar(razonSocial, datos.cuit);
		let contacto;
		if (encontrado) {
			contacto = encontrado.contacto;
			const antes = Object.keys(contacto.cambios).length;
			completar(contacto, datos);
			if (!contacto.es_cliente) contacto.cambios.es_cliente = true;
			if (encontrado.por === 'nombre') {
				coincidenciasNombre.push({
					Tipo: 'Cliente',
					Manager: `${codigos} · ${razonSocial}`,
					'CUIT Manager': datos.cuit ?? '',
					Sistema: `${contacto.id} · ${contacto.razon_social}`,
					'CUIT sistema': contacto.cuit ?? '',
					Histórico: contacto.historico ? 'Sí' : 'No'
				});
			}
			filasClientes.push({
				Acción: Object.keys(contacto.cambios).length > antes ? 'Completa' : 'Sin cambios',
				Por: encontrado.por,
				contacto,
				codigos,
				razonSocial
			});
		} else {
			contacto = crear(razonSocial, datos, { activo, es_cliente: true });
			filasClientes.push({ Acción: 'Crea', Por: '', contacto, codigos, razonSocial });
		}
		contacto.origen.push(`Cliente Manager ${codigos}`);
		if (!datos.cuit && digitos(principal.cuit)) {
			avisos.push(`Cliente ${razonSocial}: CUIT inválido en Manager (${principal.cuit})`);
		}
	}

	const ultimaCompra = new Map();
	for (const c of tabla('comp_cpbtes_acreedores')) {
		const fecha = c.fecha.slice(0, 10);
		if (fecha > (ultimaCompra.get(c.cod_acreedor) ?? '')) ultimaCompra.set(c.cod_acreedor, fecha);
	}
	const conceptos = new Map(
		tabla('comp_tipos_retenciones_conceptos')
			.filter((c) => c.cod_tipo_retencion === '1')
			.map((c) => [c.cod_concepto, c])
	);
	const retencionPorAcreedor = new Map(
		tabla('comp_acreedores_retenciones')
			.filter((r) => r.cod_tipo_retencion === '1')
			.map((r) => [r.cod_acreedor, r])
	);

	const proveedorPorContacto = new Map(sistema.proveedores.map((p) => [p.contacto_id, p]));
	const codigosUsados = new Set(sistema.proveedores.map((p) => p.codigo).filter(Boolean));
	const proveedores = [];
	for (const grupo of agruparPorCuit(tabla('comp_acreedores'), 'cod_acreedor')) {
		const principal = grupo[0];
		const razonSocial = limpiar(principal.razon_social);
		const datos = datosManager(grupo, ciudades);
		const codigos = grupo.map((f) => f.cod_acreedor);
		if (grupo.length > 1) {
			avisos.push(
				`Proveedor ${razonSocial}: ${grupo.length} fichas en Manager (${codigos.join(', ')}), se unen`
			);
		}
		const ultima =
			codigos
				.map((c) => ultimaCompra.get(c) ?? '')
				.sort()
				.at(-1) || null;
		const saldo = grupo.reduce((s, f) => s + Number(f.saldo_cc || 0), 0);
		const activo =
			grupo.some((f) => f.activo_sn === 'S') &&
			((ultima ?? '') >= DESDE_ACTIVOS || Math.abs(saldo) >= 1);

		let regimen = null;
		let excluido = false;
		for (const codigo of codigos) {
			const retencion = retencionPorAcreedor.get(codigo);
			const siap = conceptos.get(retencion?.cod_concepto)?.cod_siap;
			if (['0', '1'].includes(retencion?.cod_situacion)) excluido = true;
			if (!regimen && siap && siap !== '1' && sistema.regimenes.has(siap)) regimen = siap;
		}

		const encontrado = ubicar(razonSocial, datos.cuit);
		let contacto;
		if (encontrado) {
			contacto = encontrado.contacto;
			completar(contacto, datos);
			if (encontrado.por === 'nombre') {
				coincidenciasNombre.push({
					Tipo: 'Proveedor',
					Manager: `${codigos.join(', ')} · ${razonSocial}`,
					'CUIT Manager': datos.cuit ?? '',
					Sistema: `${contacto.id ?? 'nuevo'} · ${contacto.razon_social}`,
					'CUIT sistema': contacto.cuit ?? contacto.cambios.cuit ?? '',
					Histórico: contacto.historico ? 'Sí' : 'No'
				});
			}
		} else {
			contacto = crear(razonSocial, datos, { activo, es_cliente: false });
		}
		contacto.origen.push(`Proveedor Manager ${codigos.join(', ')}`);

		if (contacto.proveedor) {
			avisos.push(
				`Proveedor ${razonSocial} (${codigos.join(', ')}): se une con otra ficha de Manager del mismo contacto`
			);
			continue;
		}
		const existente = contacto.id ? proveedorPorContacto.get(contacto.id) : undefined;
		const codigoLibre = codigos.find((c) => !codigosUsados.has(c)) ?? null;
		if (existente) {
			existente.cambios ??= {};
			if (!existente.codigo && !existente.cambios.codigo && codigoLibre) {
				existente.cambios.codigo = codigoLibre;
				codigosUsados.add(codigoLibre);
			}
			if (!existente.regimen_ganancias && regimen) existente.cambios.regimen_ganancias = regimen;
			if (excluido) existente.cambios.excluido_ganancias = true;
			if (!existente.condiciones_pago && principal.tipodepago === 'CTDO') {
				existente.cambios.condiciones_pago = 'Contado';
			}
			proveedores.push({
				accion: 'Completa',
				existente,
				contacto,
				razonSocial,
				codigos,
				ultima,
				saldo
			});
			continue;
		}
		if (codigoLibre) codigosUsados.add(codigoLibre);
		const proveedor = {
			nuevo: true,
			codigo: codigoLibre,
			condicion_iva: datos.condicion_iva ?? 'responsable_inscripto',
			regimen_ganancias: regimen,
			excluido_ganancias: excluido,
			condiciones_pago: principal.tipodepago === 'CTDO' ? 'Contado' : null,
			activo
		};
		contacto.proveedor = proveedor;
		proveedores.push({ accion: 'Crea', proveedor, contacto, razonSocial, codigos, ultima, saldo });
		if (!datos.cuit) avisos.push(`Proveedor ${razonSocial}: sin CUIT válido en Manager`);
	}

	return { contactos, nuevos, filasClientes, proveedores, coincidenciasNombre, avisos };
}

function resumen(plan) {
	const actualizados = plan.contactos.filter((c) => Object.keys(c.cambios).length);
	const conteo = (campo) =>
		[...actualizados, ...plan.nuevos].filter((c) => !vacio(c.cambios[campo])).length;
	return {
		'Clientes en Manager (unidos por CUIT)': plan.filasClientes.length,
		'Clientes que ya estaban': plan.filasClientes.filter((f) => f.Acción !== 'Crea').length,
		'Clientes nuevos': plan.filasClientes.filter((f) => f.Acción === 'Crea').length,
		'Proveedores en Manager (unidos por CUIT)': plan.proveedores.length,
		'Proveedores que ya estaban': plan.proveedores.filter((p) => p.accion === 'Completa').length,
		'Proveedores nuevos': plan.proveedores.filter((p) => p.accion === 'Crea').length,
		'Proveedores nuevos activos': plan.proveedores.filter((p) => p.proveedor?.activo).length,
		'Contactos existentes que se completan': actualizados.length,
		'Contactos nuevos': plan.nuevos.length,
		...Object.fromEntries(CAMPOS_CONTACTO.map((c) => [`Completa ${c}`, conteo(c)])),
		'Coincidencias por nombre (revisar)': plan.coincidenciasNombre.length,
		Avisos: plan.avisos.length
	};
}

function escribirRevision(plan, archivo) {
	const libro = XLSX.utils.book_new();
	const hoja = (nombre, filas) =>
		XLSX.utils.book_append_sheet(
			libro,
			XLSX.utils.json_to_sheet(filas.length ? filas : [{ '': 'Sin filas' }]),
			nombre
		);
	hoja(
		'Resumen',
		Object.entries(resumen(plan)).map(([Concepto, Valor]) => ({ Concepto, Valor }))
	);
	const cambiosTexto = (c) =>
		Object.entries(c.cambios)
			.map(([k, v]) => `${k}: ${v}`)
			.join(' · ');
	hoja(
		'Clientes',
		plan.filasClientes.map((f) => ({
			Acción: f.Acción,
			'Encontrado por': f.Por,
			'Código Manager': f.codigos,
			'Razón social Manager': f.razonSocial,
			'Contacto sistema': f.contacto.id ?? 'nuevo',
			'Razón social sistema': f.contacto.razon_social,
			Cambios: cambiosTexto(f.contacto)
		}))
	);
	hoja(
		'Proveedores',
		plan.proveedores.map((p) => ({
			Acción: p.accion,
			'Código Manager': p.codigos.join(', '),
			'Razón social': p.razonSocial,
			'Contacto sistema': p.contacto.id ?? 'nuevo',
			'Última compra': p.ultima ?? '',
			'Saldo Manager': Math.round(p.saldo * 100) / 100,
			Activo: p.proveedor ? (p.proveedor.activo ? 'Sí' : 'No') : 'Ya estaba',
			Cambios: p.existente
				? Object.entries(p.existente.cambios ?? {})
						.map(([k, v]) => `${k}: ${v}`)
						.join(' · ')
				: `código ${p.proveedor.codigo ?? '—'} · ${p.proveedor.condicion_iva}`
		}))
	);
	hoja('Coincidencias por nombre', plan.coincidenciasNombre);
	hoja(
		'Avisos',
		plan.avisos.map((Aviso) => ({ Aviso }))
	);
	XLSX.writeFile(libro, archivo);
}

async function aplicar(pool, plan) {
	const cliente = await pool.connect();
	try {
		await cliente.query('begin');
		for (const c of plan.contactos) {
			const campos = Object.keys(c.cambios);
			if (!campos.length) continue;
			await cliente.query(
				`update contactos set ${campos.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() where id = $1`,
				[c.id, ...campos.map((k) => c.cambios[k])]
			);
		}
		for (const c of plan.nuevos) {
			const datos = {
				razon_social: c.razon_social,
				...c.cambios,
				es_cliente: c.nuevo.es_cliente,
				activo: c.nuevo.activo
			};
			const columnas = Object.keys(datos);
			const { rows } = await cliente.query(
				`insert into contactos (${columnas.join(', ')}) values (${columnas.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
				Object.values(datos)
			);
			c.id = rows[0].id;
		}
		for (const p of plan.proveedores) {
			if (p.existente) {
				const campos = Object.keys(p.existente.cambios ?? {});
				if (!campos.length) continue;
				await cliente.query(
					`update proveedores set ${campos.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() where id = $1`,
					[p.existente.id, ...campos.map((k) => p.existente.cambios[k])]
				);
				continue;
			}
			const { proveedor } = p;
			await cliente.query(
				`insert into proveedores (contacto_id, codigo, condicion_iva, regimen_ganancias, excluido_ganancias, condiciones_pago, activo)
				values ($1, $2, $3, $4, $5, $6, $7)`,
				[
					p.contacto.id,
					proveedor.codigo,
					proveedor.condicion_iva,
					proveedor.regimen_ganancias,
					proveedor.excluido_ganancias,
					proveedor.condiciones_pago,
					proveedor.activo
				]
			);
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
const tabla = leerExport(
	opciones.export,
	opciones.reload ?? path.join(opciones.export, 'reload.sql')
);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
	const plan = armarPlan(tabla, await datosSistema(pool));
	const revision = opciones.revision ?? `revision-manager-contactos-${HOY}.xlsx`;
	escribirRevision(plan, revision);
	for (const [concepto, valor] of Object.entries(resumen(plan))) {
		console.log(`[manager] ${concepto}: ${valor}`);
	}
	console.log(`[manager] Revisión en ${revision}`);
	if (opciones.aplicar) {
		await aplicar(pool, plan);
		console.log('[manager] Importación aplicada.');
	} else {
		console.log('[manager] Prueba sin cambios. Agregá --aplicar para importar.');
	}
} catch (error) {
	console.error(`[manager] ${error.stack ?? error.message}`);
	process.exitCode = 1;
} finally {
	await pool.end();
}
