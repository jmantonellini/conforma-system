export type Celda = string | number | boolean | Date | null | undefined;

export type LineaExtracto = {
	fila: number;
	fecha: string;
	descripcion: string;
	comprobante: string | null;
	importe: number;
	saldo: number | null;
	referencia: string;
};

export type LecturaExtracto = {
	lineas: LineaExtracto[];
	saldoInicial: number | null;
	saldoFinal: number | null;
	desde: string;
	hasta: string;
};

type Columnas = {
	fecha: number;
	descripcion: number[];
	comprobante: number | null;
	debito: number | null;
	credito: number | null;
	importe: number | null;
	saldo: number | null;
};

const PATRONES = {
	fecha: /^fecha( de)?( (mov(imiento)?|operacion|valor|contable))?\.?$/,
	descripcion:
		/^(concepto|descripcion|detalle|leyenda|movimiento|leyendas adicionales ?\d*|observaciones?)$/,
	comprobante:
		/^(n(ro|°|um(ero)?)?\.? ?(de )?(comprobante|cpbte|cbte|referencia)|comprobante|referencia|cpbte)\.?$/,
	debito: /^(debitos?|debe|egresos?|retiros?|importe debito)$/,
	credito: /^(creditos?|haber|ingresos?|depositos?|importe credito)$/,
	importe: /^(importe|monto|importe \$|monto \$)$/,
	saldo: /^(saldo|saldo \$|saldo parcial|saldo diario)$/
};

export function normalizarTexto(valor: Celda) {
	return String(valor ?? '')
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

export function leerImporte(valor: Celda): number | null {
	if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
	let texto = String(valor ?? '')
		.replace(/[$\s]|ARS|USD|U\$S/gi, '')
		.trim();
	if (!texto || texto === '-') return null;
	let signo = 1;
	if (/^\(.*\)$/.test(texto)) {
		signo = -1;
		texto = texto.slice(1, -1);
	}
	if (texto.endsWith('-')) {
		signo = -signo;
		texto = texto.slice(0, -1);
	}
	if (texto.startsWith('-')) {
		signo = -signo;
		texto = texto.slice(1);
	}
	const coma = texto.lastIndexOf(',');
	const punto = texto.lastIndexOf('.');
	if (coma >= 0 && punto >= 0) {
		texto = coma > punto ? texto.replace(/\./g, '').replace(',', '.') : texto.replace(/,/g, '');
	} else if (coma >= 0) {
		texto = texto.replace(/\./g, '').replace(',', '.');
	} else if (/^\d{1,3}(\.\d{3})+$/.test(texto)) {
		texto = texto.replace(/\./g, '');
	}
	if (!/^\d+(\.\d+)?$/.test(texto)) return null;
	return signo * Number(texto);
}

const dosDigitos = (n: number) => String(n).padStart(2, '0');

function fechaValida(anio: number, mes: number, dia: number) {
	if (anio < 1990 || anio > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
	const fecha = new Date(Date.UTC(anio, mes - 1, dia));
	if (fecha.getUTCMonth() !== mes - 1) return null;
	return `${anio}-${dosDigitos(mes)}-${dosDigitos(dia)}`;
}

export function leerFechaExtracto(valor: Celda): string | null {
	if (valor instanceof Date) {
		if (Number.isNaN(valor.getTime())) return null;
		const ajustada = new Date(valor.getTime() + 12 * 3600 * 1000);
		return fechaValida(
			ajustada.getUTCFullYear(),
			ajustada.getUTCMonth() + 1,
			ajustada.getUTCDate()
		);
	}
	if (typeof valor === 'number') {
		if (valor < 30000 || valor > 80000) return null;
		const fecha = new Date(Date.UTC(1899, 11, 30) + Math.round(valor) * 86400000);
		return fechaValida(fecha.getUTCFullYear(), fecha.getUTCMonth() + 1, fecha.getUTCDate());
	}
	const texto = String(valor ?? '').trim();
	let partes = texto.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
	if (partes) return fechaValida(Number(partes[1]), Number(partes[2]), Number(partes[3]));
	partes = texto.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(\s|$)/);
	if (partes) {
		const anio = Number(partes[3]);
		return fechaValida(anio < 100 ? 2000 + anio : anio, Number(partes[2]), Number(partes[1]));
	}
	return null;
}

function detectarColumnas(fila: Celda[]): Columnas | null {
	const cabeceras = fila.map(normalizarTexto);
	const primera = (patron: RegExp) => {
		const indice = cabeceras.findIndex((c) => patron.test(c));
		return indice >= 0 ? indice : null;
	};
	const fecha = primera(PATRONES.fecha);
	const debito = primera(PATRONES.debito);
	const credito = primera(PATRONES.credito);
	const importe = primera(PATRONES.importe);
	if (fecha === null) return null;
	if ((debito === null || credito === null) && importe === null) return null;
	return {
		fecha,
		descripcion: cabeceras.flatMap((c, i) => (PATRONES.descripcion.test(c) ? [i] : [])),
		comprobante: primera(PATRONES.comprobante),
		debito,
		credito,
		importe: debito !== null && credito !== null ? null : importe,
		saldo: primera(PATRONES.saldo)
	};
}

function importeDeFila(fila: Celda[], columnas: Columnas) {
	if (columnas.importe !== null) return leerImporte(fila[columnas.importe]);
	const debito = leerImporte(fila[columnas.debito!]);
	const credito = leerImporte(fila[columnas.credito!]);
	if (debito === null && credito === null) return null;
	return Math.abs(credito ?? 0) - Math.abs(debito ?? 0);
}

const redondear = (valor: number) => Math.round(valor * 100) / 100;

export function leerExtracto(filas: Celda[][]): LecturaExtracto {
	const inicio = filas.slice(0, 40).findIndex((fila) => detectarColumnas(fila) !== null);
	if (inicio < 0) {
		throw new Error(
			'No encontré las columnas del extracto: hacen falta Fecha y Débito/Crédito o Importe'
		);
	}
	const columnas = detectarColumnas(filas[inicio])!;
	const crudas: Omit<LineaExtracto, 'referencia'>[] = [];
	let saldoAnterior: number | null = null;
	for (const [indice, fila] of filas.slice(inicio + 1).entries()) {
		const fecha = leerFechaExtracto(fila[columnas.fecha]);
		const descripcion = columnas.descripcion
			.map((i) => String(fila[i] ?? '').trim())
			.filter(Boolean)
			.join(' · ');
		const saldo = columnas.saldo !== null ? leerImporte(fila[columnas.saldo]) : null;
		const importe = importeDeFila(fila, columnas);
		if (!fecha) continue;
		if (importe === null || importe === 0) {
			if (saldo !== null && /saldo/.test(normalizarTexto(descripcion)) && !crudas.length) {
				saldoAnterior = saldo;
			}
			continue;
		}
		crudas.push({
			fila: inicio + indice + 2,
			fecha,
			descripcion: descripcion || 'Sin concepto',
			comprobante:
				columnas.comprobante !== null
					? String(fila[columnas.comprobante] ?? '').trim() || null
					: null,
			importe: redondear(importe),
			saldo: saldo === null ? null : redondear(saldo)
		});
	}
	if (!crudas.length) throw new Error('El extracto no tiene movimientos con fecha e importe');
	if (crudas[0].fecha > crudas[crudas.length - 1].fecha) crudas.reverse();

	const vistas = new Map<string, number>();
	const lineas = crudas.map((linea) => {
		const base = `${linea.fecha}|${linea.importe.toFixed(2)}|${normalizarTexto(linea.descripcion).slice(0, 120)}|${linea.comprobante ?? ''}`;
		const ocurrencia = (vistas.get(base) ?? 0) + 1;
		vistas.set(base, ocurrencia);
		return { ...linea, referencia: `${base}|${ocurrencia}` };
	});

	const primera = lineas[0];
	const ultima = lineas[lineas.length - 1];
	return {
		lineas,
		saldoInicial:
			saldoAnterior ?? (primera.saldo !== null ? redondear(primera.saldo - primera.importe) : null),
		saldoFinal: ultima.saldo,
		desde: primera.fecha,
		hasta: ultima.fecha
	};
}

const GASTO_BANCARIO =
	/comision|impuesto|imp\.|ley 25\.?413|deb(ito)?\.? ?y ?cred|iva|percep|sellos|mantenimiento|interes|cargo|sircreb|ingresos brutos|iibb|retencion|seguro|costo|servicio de cuenta|paquete/;

export function sugerirTipo(linea: Pick<LineaExtracto, 'importe' | 'descripcion'>) {
	if (linea.importe > 0) return 'ingreso' as const;
	return GASTO_BANCARIO.test(normalizarTexto(linea.descripcion))
		? ('gasto_bancario' as const)
		: ('egreso' as const);
}

export function numerosEnTexto(texto: string) {
	return new Set((texto.match(/\d{4,}/g) ?? []).map((n) => n.replace(/^0+/, '')));
}
