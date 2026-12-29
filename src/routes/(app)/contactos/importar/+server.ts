import { requirePermission } from '#lib/server/auth/permissions.ts';
import { importarExcel, normalizar, numero, rechazar } from '#lib/server/excel.ts';
import {
	booleano,
	mapearFilaContactoExcel,
	normalizarCabecera
} from '#lib/modulos/contactos/importar-excel.server.ts';

export async function POST({ request }) {
	await requirePermission('contactos', 'create');
	return importarExcel(request, (cabecera, filas, errores) => {
		const cabeceras = cabecera.map(normalizarCabecera);
		if (!cabeceras.includes('razon_social')) return rechazar('Falta la columna razón social');
		return filas.map((fila, indice) => {
			const filaMapeada = Object.fromEntries(
				cabeceras.map((cabecera, columna) => [cabecera ?? '', fila[columna]])
			);
			const valor = (campo: string) => filaMapeada[campo];
			const razonSocial = String(valor('razon_social') ?? '').trim();
			const rol = normalizar(valor('rol')) || 'ninguno';
			const porcentaje = numero(valor('porcentaje_compensacion') || 0);
			const saldo = numero(valor('saldo_disponible') || 0);
			if (!razonSocial) errores.push(`Fila ${indice + 2}: razón social vacía`);
			if (!['ninguno', 'cliente', 'proveedor'].includes(rol))
				errores.push(`Fila ${indice + 2}: rol inválido`);
			if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > 100)
				errores.push(`Fila ${indice + 2}: comisión inválida`);
			if (!Number.isFinite(saldo) || saldo < 0) errores.push(`Fila ${indice + 2}: saldo inválido`);
			return {
				...mapearFilaContactoExcel(filaMapeada),
				razon_social: razonSocial,
				rol: rol as 'ninguno' | 'cliente' | 'proveedor',
				es_distribuidor: booleano(valor('es_distribuidor')),
				porcentaje_compensacion: porcentaje,
				saldo_disponible: saldo,
				codigo_proveedor: String(valor('codigo_proveedor') ?? '').trim() || undefined,
				contacto_proveedor: String(valor('contacto_proveedor') ?? '').trim() || undefined,
				condiciones_pago: String(valor('condiciones_pago') ?? '').trim() || undefined
			};
		});
	});
}
