import { fechaInput, textoFecha } from './fechas';

export const PERIODOS = [
	{ valor: 'hoy', etiqueta: 'Hoy' },
	{ valor: 'semana', etiqueta: 'Esta semana' },
	{ valor: 'mes', etiqueta: 'Este mes' },
	{ valor: 'mes_pasado', etiqueta: 'Mes pasado' },
	{ valor: 'ultimos_30', etiqueta: 'Últimos 30 días' },
	{ valor: 'trimestre', etiqueta: 'Últimos 3 meses' },
	{ valor: 'anio', etiqueta: 'Este año' }
] as const;

export type Rango = { desde: string; hasta: string };

const PATRON_RANGO = /^(\d{4}-\d{2}-\d{2})?_(\d{4}-\d{2}-\d{2})?$/;

const aFecha = (texto: string) => new Date(`${texto}T12:00:00Z`);
const aTexto = (fecha: Date) => fecha.toISOString().slice(0, 10);

function sumarDias(texto: string, dias: number) {
	const fecha = aFecha(texto);
	fecha.setUTCDate(fecha.getUTCDate() + dias);
	return aTexto(fecha);
}

function inicioDeMes(texto: string, meses = 0) {
	const fecha = aFecha(texto);
	return aTexto(new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth() + meses, 1, 12)));
}

export function resolverPeriodo(valor: string, hoy = fechaInput()): Partial<Rango> | null {
	switch (valor) {
		case 'hoy':
			return { desde: hoy, hasta: hoy };
		case 'semana': {
			const dia = (aFecha(hoy).getUTCDay() + 6) % 7;
			return { desde: sumarDias(hoy, -dia), hasta: sumarDias(hoy, 6 - dia) };
		}
		case 'mes':
			return { desde: inicioDeMes(hoy), hasta: sumarDias(inicioDeMes(hoy, 1), -1) };
		case 'mes_pasado':
			return { desde: inicioDeMes(hoy, -1), hasta: sumarDias(inicioDeMes(hoy), -1) };
		case 'ultimos_30':
			return { desde: sumarDias(hoy, -29), hasta: hoy };
		case 'trimestre':
			return { desde: sumarDias(hoy, -90), hasta: hoy };
		case 'anio':
			return { desde: `${hoy.slice(0, 4)}-01-01`, hasta: `${hoy.slice(0, 4)}-12-31` };
	}
	const rango = PATRON_RANGO.exec(valor);
	if (!rango || (!rango[1] && !rango[2])) return null;
	return { desde: rango[1], hasta: rango[2] };
}

export const valorRango = (desde: string, hasta: string) =>
	desde || hasta ? `${desde}_${hasta}` : '';

export function etiquetaPeriodo(valor: string) {
	const predefinido = PERIODOS.find((periodo) => periodo.valor === valor);
	if (predefinido) return predefinido.etiqueta;
	const rango = resolverPeriodo(valor);
	if (!rango) return '';
	if (rango.desde && rango.hasta) return `${textoFecha(rango.desde)} – ${textoFecha(rango.hasta)}`;
	return rango.desde ? `Desde ${textoFecha(rango.desde)}` : `Hasta ${textoFecha(rango.hasta!)}`;
}
