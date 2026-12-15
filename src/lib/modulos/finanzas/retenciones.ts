import { redondearPrecio } from '#lib/utils/precios.ts';
import type { CondicionIva, TramoEscala } from './tipos';

export type Regimen = {
	codigo: string;
	descripcion: string;
	minimo_no_sujeto: number;
	alicuota_inscripto: number;
	alicuota_no_inscripto: number;
	escala: TramoEscala[] | null;
	minimo_retencion: number;
};

export type DatosRetencion = {
	regimen: Regimen | null;
	condicion: CondicionIva;
	excluido: boolean;
	base: number;
	acumuladoMes: number;
	retenidoMes: number;
};

export type ResultadoRetencion = {
	importe: number;
	base: number;
	sujeto: number;
	motivo: string | null;
};

export function aplicarEscala(monto: number, escala: TramoEscala[]) {
	if (monto <= 0) return 0;
	const tramo =
		escala.find((t) => monto > t.desde && (t.hasta === null || monto <= t.hasta)) ??
		escala[escala.length - 1];
	return redondearPrecio(tramo.fijo + ((monto - tramo.desde) * tramo.porcentaje) / 100);
}

const NO_SUJETOS: Partial<Record<CondicionIva, string>> = {
	monotributo: 'Monotributista: no corresponde retener Ganancias',
	exento: 'Exento: no corresponde retener Ganancias',
	consumidor_final: 'Sin condición fiscal: no corresponde retener'
};

export function calcularRetencionGanancias(datos: DatosRetencion): ResultadoRetencion {
	const base = redondearPrecio(Math.max(datos.base, 0));
	const sinRetencion = (motivo: string, sujeto = 0) => ({ importe: 0, base, sujeto, motivo });
	if (!datos.regimen) return sinRetencion('El proveedor no tiene régimen de Ganancias asignado');
	if (datos.excluido) return sinRetencion('Tiene certificado de exclusión de Ganancias');
	const noSujeto = NO_SUJETOS[datos.condicion];
	if (noSujeto) return sinRetencion(noSujeto);
	if (!base) return sinRetencion('No hay base imponible');

	const regimen = datos.regimen;
	let importe: number;
	let sujeto: number;
	if (datos.condicion === 'no_inscripto') {
		sujeto = base;
		importe = (base * regimen.alicuota_no_inscripto) / 100;
	} else {
		sujeto = redondearPrecio(Math.max(datos.acumuladoMes + base - regimen.minimo_no_sujeto, 0));
		const impuesto = regimen.escala?.length
			? aplicarEscala(sujeto, regimen.escala)
			: (sujeto * regimen.alicuota_inscripto) / 100;
		importe = impuesto - datos.retenidoMes;
	}
	importe = redondearPrecio(Math.max(importe, 0));
	if (!sujeto) return sinRetencion('Los pagos del mes no superan el mínimo no sujeto', 0);
	if (importe < regimen.minimo_retencion) {
		return sinRetencion(
			`La retención (${importe.toFixed(2)}) es menor al mínimo de ${regimen.minimo_retencion}`,
			sujeto
		);
	}
	return { importe, base, sujeto, motivo: null };
}

export function baseSinIva(comprobante: {
	total: number;
	neto_gravado: number;
	no_gravado: number;
	exento: number;
}) {
	const neto = comprobante.neto_gravado + comprobante.no_gravado + comprobante.exento;
	if (!comprobante.total || !neto) return 1;
	return Math.min(neto / comprobante.total, 1);
}
