import * as XLSX from 'xlsx';
import {
	ETIQUETA_LIBRO,
	ETIQUETA_TIPO_CONTABLE,
	LIBROS,
	type Libro
} from '#lib/modulos/finanzas/contabilidad.ts';
import {
	getDiario,
	getPlanCuentas,
	getSumasYSaldos
} from '#lib/modulos/finanzas/contabilidad.remote.ts';
import { fechaInput } from '#lib/utils/fechas.ts';
import { etiquetaPeriodo } from '#lib/utils/periodos.ts';
import { redondearPrecio } from '#lib/utils/precios.ts';
import type { RequestHandler } from './$types';

const DIA = 86_400_000;
const fechaCelda = (fecha: Date) =>
	(Date.parse(`${fechaInput(fecha)}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / DIA;

export const GET: RequestHandler = async ({ url }) => {
	const periodo = url.searchParams.get('fecha') || 'mes';
	const libros = (url.searchParams.get('libro') ?? '')
		.split(',')
		.filter((l): l is Libro => (LIBROS as readonly string[]).includes(l));
	const [diario, sumas, plan] = await Promise.all([
		getDiario({ periodo, libros, exportar: true }),
		getSumasYSaldos(periodo),
		getPlanCuentas()
	]);

	const libro = XLSX.utils.book_new();
	const hoja = (nombre: string, filas: unknown[][], anchos: number[], columnaFecha?: number) => {
		const planilla = XLSX.utils.aoa_to_sheet(filas);
		if (columnaFecha !== undefined) {
			for (let r = 1; r < filas.length; r++) {
				const celda = planilla[XLSX.utils.encode_cell({ r, c: columnaFecha })];
				if (celda?.t === 'n') celda.z = 'dd/mm/yyyy';
			}
		}
		planilla['!cols'] = anchos.map((wch) => ({ wch }));
		XLSX.utils.book_append_sheet(libro, planilla, nombre);
	};

	const renglones = diario.asientos.flatMap((asiento, indice) =>
		asiento.renglones.map((r) => ({ ...r, asiento, numero: indice + 1 }))
	);

	hoja(
		'Diario',
		[
			['Asiento', 'Fecha', 'Subdiario', 'Concepto', 'Código', 'Cuenta', 'Debe', 'Haber'],
			...renglones.map((r) => [
				r.numero,
				fechaCelda(r.asiento.fecha),
				ETIQUETA_LIBRO[r.asiento.libro],
				r.asiento.concepto,
				r.codigo ?? '',
				r.nombre ?? `Sin cuenta: ${r.falta}`,
				r.debe,
				r.haber
			])
		],
		[8, 11, 12, 50, 10, 34, 15, 15],
		1
	);

	const porCuenta = Map.groupBy(renglones, (r) => r.cuenta_id);
	const mayor: unknown[][] = [
		['Código', 'Cuenta', 'Fecha', 'Subdiario', 'Concepto', 'Debe', 'Haber', 'Saldo']
	];
	for (const cuenta of sumas.filas) {
		let saldo = 0;
		for (const r of porCuenta.get(cuenta.cuenta_id) ?? []) {
			saldo = redondearPrecio(saldo + r.debe - r.haber);
			mayor.push([
				cuenta.codigo ?? '',
				cuenta.nombre,
				fechaCelda(r.asiento.fecha),
				ETIQUETA_LIBRO[r.asiento.libro],
				r.asiento.concepto,
				r.debe,
				r.haber,
				saldo
			]);
		}
	}
	hoja('Mayor', mayor, [10, 34, 11, 12, 50, 15, 15, 15], 2);

	if (!libros.length) {
		hoja(
			'Sumas y saldos',
			[
				['Código', 'Cuenta', 'Tipo', 'Debe', 'Haber', 'Saldo deudor', 'Saldo acreedor'],
				...sumas.filas.map((s) => [
					s.codigo ?? '',
					s.nombre,
					s.tipo ? ETIQUETA_TIPO_CONTABLE[s.tipo] : '',
					s.debe,
					s.haber,
					Math.max(s.saldo, 0),
					Math.max(-s.saldo, 0)
				])
			],
			[10, 38, 18, 16, 16, 16, 16]
		);
	}
	hoja(
		'Plan de cuentas',
		[
			['Código', 'Cuenta', 'Tipo', 'Imputable'],
			...plan.map((c) => [
				c.codigo,
				`${'  '.repeat(c.nivel)}${c.nombre}`,
				ETIQUETA_TIPO_CONTABLE[c.tipo],
				c.imputable ? 'Sí' : 'No'
			])
		],
		[10, 48, 18, 10]
	);

	const nombre = etiquetaPeriodo(periodo) ? periodo.replaceAll('_', '-') : 'periodo';
	return new Response(XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), {
		headers: {
			'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			'Content-Disposition': `attachment; filename="contabilidad-${nombre}.xlsx"`,
			'Cache-Control': 'no-store'
		}
	});
};
