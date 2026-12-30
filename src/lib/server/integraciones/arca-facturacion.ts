import { dev } from '$app/env';
import { ARCA_FACTURACION } from '$app/env/private';
import { clienteArca } from './arca';

export const facturacionSimulada = () => dev || ARCA_FACTURACION === 'simulada';

export type SolicitudArca = {
	puntoVenta: number;
	tipo: number;
	concepto: number;
	documentoTipo: number;
	documento: number;
	fecha: string;
	servicioDesde?: string;
	servicioHasta?: string;
	vencimientoPago?: string;
	neto: number;
	iva: number;
	noGravado: number;
	exento: number;
	total: number;
	condicionIvaReceptor: number;
	alicuotas: { id: number; base: number; importe: number }[];
	asociado?: { tipo: number; puntoVenta: number; numero: number; cuit: string; fecha: string };
};

export type RespuestaArca = {
	aprobado: boolean;
	cae: string | null;
	vencimiento: string | null;
	mensaje: string | null;
};

type Mensaje = { Code?: number; Msg?: string };

const unirMensajes = (...grupos: (Mensaje[] | undefined)[]) =>
	grupos
		.flatMap((grupo) => grupo ?? [])
		.map((m) => `${m.Code ? `${m.Code}: ` : ''}${m.Msg ?? ''}`.trim())
		.filter(Boolean)
		.join(' · ') || null;

const SIN_RESULTADOS = 602;

export async function puntosDeVentaArca() {
	const arca = await clienteArca();
	const { resultGet, errors } = await arca.electronicBillingService.getSalesPoints();
	const fallas = (errors?.err ?? []).filter(({ code }) => Number(code) !== SIN_RESULTADOS);
	if (fallas.length) throw new Error(fallas.map(({ code, msg }) => `${code}: ${msg}`).join(' · '));
	return (resultGet?.ptoVenta ?? [])
		.filter(({ bloqueado, fechaBaja }) => bloqueado !== 'S' && !/^\d{8}$/.test(fechaBaja ?? ''))
		.map(({ nro }) => Number(nro));
}

export function explicarErrorArca(mensaje: string) {
	if (/notAuthorized|no autorizado a acceder/i.test(mensaje)) {
		return 'ARCA reconoce el certificado, pero falta autorizarlo para Facturación Electrónica en el Administrador de Relaciones (paso 3).';
	}
	if (/alreadyAuthenticated|ya posee un TA valido/i.test(mensaje)) {
		return 'ARCA ya le dio acceso a este certificado hace un rato y no lo repite. Probá de nuevo más tarde.';
	}
	if (/cms\.cert|certificado (expirado|no emitido|revocado)/i.test(mensaje)) {
		return 'ARCA no acepta el certificado. Generá uno nuevo desde el paso 1.';
	}
	return `ARCA no respondió como se esperaba: ${mensaje}`;
}

export async function ultimoAutorizado(puntoVenta: number, tipo: number) {
	const arca = await clienteArca();
	const resultado = await arca.electronicBillingService.getLastVoucher(puntoVenta, tipo);
	return Number(resultado.cbteNro ?? 0);
}

export async function consultarComprobante(puntoVenta: number, tipo: number, numero: number) {
	const arca = await clienteArca();
	return arca.electronicBillingService.getVoucherInfo(numero, puntoVenta, tipo);
}

export async function autorizarComprobante(
	numero: number,
	s: SolicitudArca
): Promise<RespuestaArca> {
	const arca = await clienteArca();
	const conFechas = s.concepto !== 1;
	const { response, cae, caeFchVto } = await arca.electronicBillingService.createVoucher({
		CantReg: 1,
		PtoVta: s.puntoVenta,
		CbteTipo: s.tipo,
		Concepto: s.concepto,
		DocTipo: s.documentoTipo,
		DocNro: s.documento,
		CbteDesde: numero,
		CbteHasta: numero,
		CbteFch: s.fecha,
		ImpTotal: s.total,
		ImpTotConc: s.noGravado,
		ImpNeto: s.neto,
		ImpOpEx: s.exento,
		ImpIVA: s.iva,
		ImpTrib: 0,
		...(conFechas && {
			FchServDesde: s.servicioDesde,
			FchServHasta: s.servicioHasta,
			FchVtoPago: s.vencimientoPago
		}),
		MonId: 'PES',
		MonCotiz: 1,
		CondicionIVAReceptorId: s.condicionIvaReceptor,
		...(s.alicuotas.length && {
			Iva: s.alicuotas.map((a) => ({ Id: a.id, BaseImp: a.base, Importe: a.importe }))
		}),
		...(s.asociado && {
			CbtesAsoc: [
				{
					Tipo: s.asociado.tipo,
					PtoVta: s.asociado.puntoVenta,
					Nro: s.asociado.numero,
					Cuit: s.asociado.cuit,
					CbteFch: s.asociado.fecha
				}
			]
		})
	});
	const detalle = response.FeDetResp?.FECAEDetResponse?.[0];
	return {
		aprobado: detalle?.Resultado === 'A' && Boolean(cae),
		cae: cae || null,
		vencimiento: caeFchVto || null,
		mensaje: unirMensajes(response.Errors?.Err, detalle?.Observaciones?.Obs, response.Events?.Evt)
	};
}
