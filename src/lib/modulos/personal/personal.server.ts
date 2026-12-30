import { error } from '@sveltejs/kit';
import {
	and,
	asc,
	count,
	eq,
	getTableColumns,
	ilike,
	inArray,
	isNotNull,
	ne,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { registrarAuditoria } from '#lib/server/auditoria.ts';
import { db, type Tx } from '#lib/server/db/index.ts';
import { exigirExistentes } from '#lib/server/db/referencias.ts';
import {
	departamentos,
	empleados,
	puestos,
	sedes,
	sesiones,
	usuarios
} from '#lib/server/db/schema/index.ts';
import { enSedePropia, limiteDeSede } from '#lib/server/db/sede.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import { condicionPeriodo, ordenSegun } from '#lib/server/listados.ts';
import { opcionesSedes } from '#lib/modulos/configuracion/sedes.server.ts';
import {
	actualizarUsuarioTx,
	exigirUsuarioModificableTx
} from '#lib/modulos/configuracion/usuarios.server.ts';
import { palabrasBusqueda } from '#lib/utils/busqueda.ts';
import { fechaDesdeInput, fechaInput, textoFecha } from '#lib/utils/fechas.ts';
import type { FiltrosEmpleados } from './filtros';
import type { DatosBaja, DatosEmpleado, DatosReingreso } from './personal.schema';
import { nombreCompleto, type ORDEN_EMPLEADOS } from './tipos';

export type ActorPersonal = { id: number; es_plataforma: boolean };

const jefes = alias(empleados, 'jefes');
const estaActivo = sql`${empleados.activo} is not false`;
const nombreJefe = sql<
	string | null
>`nullif(concat_ws(' ', ${jefes.nombre}, ${jefes.apellido}), '')`;

const COLUMNAS_ORDEN: Record<(typeof ORDEN_EMPLEADOS)[number], (AnyColumn | SQL)[]> = {
	nombre: [sql`lower(${empleados.apellido})`, sql`lower(${empleados.nombre})`],
	legajo: [sql`length(${empleados.legajo})`, empleados.legajo],
	departamento: [sql`lower(${departamentos.nombre})`],
	puesto: [sql`lower(${puestos.nombre})`],
	ingreso: [empleados.fecha_ingreso]
};

const { notas: _notas, empresa_id: _empresa, ...COLUMNAS_LISTADO } = getTableColumns(empleados);

const condiciones = (filtros: Partial<FiltrosEmpleados>) =>
	and(
		enSedePropia(empleados.sede_id),
		filtros.estado === 'todos'
			? undefined
			: filtros.estado === 'bajas'
				? eq(empleados.activo, false)
				: estaActivo,
		...palabrasBusqueda(filtros.search ?? '').map((palabra) =>
			ilike(
				sql`concat_ws(' ', ${empleados.nombre}, ${empleados.apellido}, ${empleados.legajo}, ${empleados.dni})`,
				`%${palabra}%`
			)
		),
		filtros.sedes?.length ? inArray(empleados.sede_id, filtros.sedes) : undefined,
		filtros.departamentos?.length
			? inArray(empleados.departamento_id, filtros.departamentos)
			: undefined,
		filtros.puestos?.length ? inArray(empleados.puesto_id, filtros.puestos) : undefined,
		filtros.zonas?.length
			? inArray(sql`replace(${empleados.zona}, ',', '')`, filtros.zonas)
			: undefined,
		condicionPeriodo(empleados.fecha_ingreso, filtros.ingreso)
	);

export async function listarEmpleados(
	filtros: Partial<FiltrosEmpleados> & { limit?: number },
	ejecutor: Ejecutor = db
) {
	const { page = 1, limit = 50 } = filtros;
	const where = condiciones(filtros);
	const data = await ejecutor
		.select({
			...COLUMNAS_LISTADO,
			sede: sedes.nombre,
			departamento: departamentos.nombre,
			puesto: puestos.nombre,
			jefe: nombreJefe
		})
		.from(empleados)
		.leftJoin(sedes, eq(sedes.id, empleados.sede_id))
		.leftJoin(departamentos, eq(departamentos.id, empleados.departamento_id))
		.leftJoin(puestos, eq(puestos.id, empleados.puesto_id))
		.leftJoin(jefes, eq(jefes.id, empleados.jefe_id))
		.where(where)
		.orderBy(
			...(ordenSegun(COLUMNAS_ORDEN, filtros.sort ?? 'nombre', filtros.direction ?? 'asc') ?? []),
			asc(empleados.id)
		)
		.limit(limit)
		.offset((page - 1) * limit);
	const [{ total }] = await ejecutor.select({ total: count() }).from(empleados).where(where);
	return { data, total, totalPages: Math.ceil(total / limit), currentPage: page };
}

export async function obtenerEmpleado(id: number, ejecutor: Ejecutor = db) {
	const [empleado] = await ejecutor
		.select({
			...getTableColumns(empleados),
			sede: sedes.nombre,
			departamento: departamentos.nombre,
			puesto: puestos.nombre,
			jefe: nombreJefe,
			usuario: { id: usuarios.id, username: usuarios.username, activo: usuarios.activo }
		})
		.from(empleados)
		.leftJoin(sedes, eq(sedes.id, empleados.sede_id))
		.leftJoin(departamentos, eq(departamentos.id, empleados.departamento_id))
		.leftJoin(puestos, eq(puestos.id, empleados.puesto_id))
		.leftJoin(jefes, eq(jefes.id, empleados.jefe_id))
		.leftJoin(usuarios, eq(usuarios.empleado_id, empleados.id))
		.where(and(eq(empleados.id, id), enSedePropia(empleados.sede_id)))
		.limit(1);
	if (!empleado) error(404, 'Empleado no encontrado');
	return empleado;
}

export const personasACargo = (id: number, ejecutor: Ejecutor = db) =>
	ejecutor
		.select({
			id: empleados.id,
			nombre: empleados.nombre,
			apellido: empleados.apellido,
			puesto: puestos.nombre
		})
		.from(empleados)
		.leftJoin(puestos, eq(puestos.id, empleados.puesto_id))
		.where(and(eq(empleados.jefe_id, id), estaActivo, enSedePropia(empleados.sede_id)))
		.orderBy(asc(empleados.apellido), asc(empleados.nombre));

export async function opcionesPersonal(ejecutor: Ejecutor = db) {
	const catalogo = (tabla: typeof departamentos | typeof puestos) =>
		ejecutor
			.select({ id: tabla.id, nombre: tabla.nombre, activo: tabla.activo })
			.from(tabla)
			.orderBy(asc(sql`lower(${tabla.nombre})`));
	const usados = async (columna: AnyColumn) =>
		(
			await ejecutor
				.selectDistinct({ valor: sql<string>`${columna}` })
				.from(empleados)
				.where(and(isNotNull(columna), enSedePropia(empleados.sede_id)))
				.orderBy(sql`1`)
		).map((fila) => fila.valor);
	return {
		sedes: await opcionesSedes(ejecutor),
		departamentos: await catalogo(departamentos),
		puestos: await catalogo(puestos),
		zonas: await usados(empleados.zona),
		convenios: await usados(empleados.convenio),
		categorias: await usados(empleados.categoria),
		jefes: await ejecutor
			.select({ id: empleados.id, nombre: empleados.nombre, apellido: empleados.apellido })
			.from(empleados)
			.where(and(estaActivo, enSedePropia(empleados.sede_id)))
			.orderBy(asc(empleados.apellido), asc(empleados.nombre))
	};
}

async function exigirDatosLibresTx(tx: Tx, datos: DatosEmpleado) {
	for (const [campo, etiqueta] of [
		['legajo', 'el legajo'],
		['dni', 'el DNI'],
		['email', 'el email']
	] as const) {
		const valor = datos[campo];
		if (!valor) continue;
		const [otro] = await tx
			.select({
				nombre: empleados.nombre,
				apellido: empleados.apellido,
				activo: empleados.activo
			})
			.from(empleados)
			.where(and(eq(empleados[campo], valor), datos.id ? ne(empleados.id, datos.id) : undefined))
			.limit(1);
		if (otro) {
			const baja = otro.activo === false ? ', que está de baja' : '';
			error(400, `Ya tiene ${etiqueta} ${valor} ${nombreCompleto(otro)}${baja}`);
		}
	}
}

async function exigirJefeValidoTx(tx: Tx, id: number | undefined, jefeId: number | null) {
	await exigirExistentes(tx, empleados, jefeId, 'El responsable no existe');
	if (!id || !jefeId) return;
	if (id === jefeId) error(400, 'Nadie puede ser su propio responsable');
	const { rows } = await tx.execute(sql`
		with recursive cadena(id, jefe_id) as (
			select e.id, e.jefe_id from empleados e where e.id = ${jefeId}
			union
			select e.id, e.jefe_id from empleados e join cadena c on e.id = c.jefe_id
		)
		select 1 from cadena where id = ${id}
	`);
	if (rows.length) error(400, 'Esa persona está a cargo de este empleado');
}

const aFecha = (dia: string | null) => (dia ? fechaDesdeInput(dia) : null);

const CAMPOS_AUDITADOS = {
	nombre: 'Nombre',
	apellido: 'Apellido',
	legajo: 'Legajo',
	dni: 'DNI',
	email: 'Email',
	telefono: 'Teléfono',
	direccion: 'Dirección',
	fecha_nacimiento: 'Nacimiento',
	fecha_ingreso: 'Ingreso',
	sede: 'Sede',
	departamento: 'Departamento',
	puesto: 'Puesto',
	jefe: 'Responsable',
	zona: 'Zona',
	horas_semanales: 'Horas semanales',
	convenio: 'Convenio',
	categoria: 'Categoría'
} as const;

const legible = (valor: Date | string | number | null) =>
	valor === null ? '—' : valor instanceof Date ? textoFecha(fechaInput(valor)) : String(valor);

type Ficha = Awaited<ReturnType<typeof obtenerEmpleado>>;

function cambiosDe(antes: Ficha, despues: Ficha) {
	const cambios = Object.entries(CAMPOS_AUDITADOS).flatMap(([campo, etiqueta]) => {
		const [previo, nuevo] = [antes, despues].map((ficha) =>
			legible(ficha[campo as keyof typeof CAMPOS_AUDITADOS])
		);
		return previo === nuevo ? [] : [`${etiqueta}: ${previo} → ${nuevo}`];
	});
	if (antes.notas !== despues.notas) cambios.push('Notas');
	return cambios;
}

async function bloquearEmpleadoTx(tx: Tx, id: number) {
	const [empleado] = await tx
		.select({ id: empleados.id })
		.from(empleados)
		.where(eq(empleados.id, id))
		.for('update');
	if (!empleado) error(404, 'Empleado no encontrado');
	return obtenerEmpleado(id, tx);
}

const auditar = (
	tx: Tx,
	empleadoId: number,
	actor: ActorPersonal,
	accion: 'alta' | 'edicion' | 'baja' | 'reingreso',
	detalle: string
) =>
	registrarAuditoria(tx, {
		entidad: 'empleado',
		entidadId: empleadoId,
		usuarioId: actor.id,
		accion,
		detalle
	});

export async function guardarEmpleadoTx(tx: Tx, datos: DatosEmpleado, actor: ActorPersonal) {
	const antes = datos.id ? await bloquearEmpleadoTx(tx, datos.id) : null;
	await exigirExistentes(
		tx,
		departamentos,
		datos.departamento_id,
		'No se encontró el departamento'
	);
	await exigirExistentes(tx, sedes, datos.sede_id, 'Sede no encontrada');
	await exigirExistentes(tx, puestos, datos.puesto_id, 'No se encontró el puesto');
	await exigirJefeValidoTx(tx, datos.id, datos.jefe_id);
	await exigirDatosLibresTx(tx, datos);
	if (
		antes?.fecha_baja &&
		datos.fecha_ingreso &&
		datos.fecha_ingreso > fechaInput(antes.fecha_baja)
	) {
		error(400, 'El ingreso no puede ser posterior a la baja');
	}

	const { id, ...campos } = datos;
	const valores = {
		...campos,
		sede_id: (await limiteDeSede(tx)) ?? datos.sede_id,
		fecha_nacimiento: aFecha(datos.fecha_nacimiento),
		fecha_ingreso: aFecha(datos.fecha_ingreso)
	};
	if (!antes || !id) {
		const [nuevo] = await tx.insert(empleados).values(valores).returning({ id: empleados.id });
		await auditar(
			tx,
			nuevo.id,
			actor,
			'alta',
			datos.fecha_ingreso ? `Ingreso: ${textoFecha(datos.fecha_ingreso)}` : 'Sin fecha de ingreso'
		);
		return nuevo.id;
	}
	await tx.update(empleados).set(valores).where(eq(empleados.id, id));
	const cambios = cambiosDe(antes, await obtenerEmpleado(id, tx));
	if (cambios.length) await auditar(tx, id, actor, 'edicion', cambios.join('\n'));
	return id;
}

async function cambiarUsuarioTx(tx: Tx, ficha: Ficha, activo: boolean, actor: ActorPersonal) {
	if (!ficha.usuario) return '';
	if (ficha.usuario.id === actor.id) error(400, 'No podés desactivar tu propio usuario');
	await exigirUsuarioModificableTx(tx, actor, ficha.usuario.id);
	await actualizarUsuarioTx(tx, actor.id, ficha.usuario.id, { activo });
	await tx.delete(sesiones).where(eq(sesiones.user_id, ficha.usuario.id));
	return `\nUsuario ${ficha.usuario.username} ${activo ? 'activado' : 'desactivado'}`;
}

export async function darDeBajaTx(
	tx: Tx,
	{ id, fecha, motivo, desactivar_usuario }: DatosBaja,
	actor: ActorPersonal
) {
	const ficha = await bloquearEmpleadoTx(tx, id);
	if (ficha.fecha_ingreso && fecha < fechaInput(ficha.fecha_ingreso)) {
		error(400, 'La baja no puede ser anterior al ingreso');
	}
	await tx
		.update(empleados)
		.set({ activo: false, fecha_baja: fechaDesdeInput(fecha), motivo_baja: motivo })
		.where(eq(empleados.id, id));
	const usuario = desactivar_usuario ? await cambiarUsuarioTx(tx, ficha, false, actor) : '';
	const corregida = ficha.activo === false ? 'Corregida: ' : '';
	await auditar(
		tx,
		id,
		actor,
		'baja',
		`${corregida}${[textoFecha(fecha), motivo].filter(Boolean).join(' · ')}${usuario}`
	);
}

export async function reincorporarTx(
	tx: Tx,
	{ id, fecha, activar_usuario }: DatosReingreso,
	actor: ActorPersonal
) {
	const ficha = await bloquearEmpleadoTx(tx, id);
	if (ficha.activo !== false) error(400, 'El empleado ya está activo');
	if (fecha && ficha.fecha_baja && fecha < fechaInput(ficha.fecha_baja)) {
		error(400, 'El reingreso no puede ser anterior a la baja');
	}
	await tx
		.update(empleados)
		.set({
			activo: true,
			fecha_baja: null,
			motivo_baja: null,
			...(fecha && { fecha_ingreso: fechaDesdeInput(fecha) })
		})
		.where(eq(empleados.id, id));
	const usuario = activar_usuario ? await cambiarUsuarioTx(tx, ficha, true, actor) : '';
	const anterior = [
		`ingresó ${legible(ficha.fecha_ingreso)}`,
		`baja ${legible(ficha.fecha_baja)}`,
		ficha.motivo_baja
	]
		.filter(Boolean)
		.join(', ');
	await auditar(
		tx,
		id,
		actor,
		'reingreso',
		fecha
			? `${textoFecha(fecha)}\nPeríodo anterior: ${anterior}${usuario}`
			: `Baja deshecha (${anterior})${usuario}`
	);
}
