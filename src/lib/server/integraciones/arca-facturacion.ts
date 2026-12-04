import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { clienteArca } from './arca';

export const facturacionSimulada = () => dev || env.ARCA_FACTURACION === 'simulada';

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
