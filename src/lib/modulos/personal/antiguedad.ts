import { fechaInput } from '#lib/utils/fechas.ts';

function mesesEntre(desde: string, hasta: string) {
	const [anioDesde, mesDesde, diaDesde] = desde.split('-').map(Number);
	const [anioHasta, mesHasta, diaHasta] = hasta.split('-').map(Number);
	const meses = (anioHasta - anioDesde) * 12 + mesHasta - mesDesde;
	return diaHasta < diaDesde ? meses - 1 : meses;
}

const plural = (cantidad: number, singular: string, varios: string) =>
	`${cantidad} ${cantidad === 1 ? singular : varios}`;

export function antiguedad(
	ingreso: Date | string | null,
	hasta: Date | string | null = new Date()
): string | null {
	if (!ingreso) return null;
	const meses = mesesEntre(fechaInput(ingreso), fechaInput(hasta ?? new Date()));
	if (meses < 0) return null;
	if (!meses) return 'Menos de un mes';
	const anios = Math.floor(meses / 12);
	const resto = meses % 12;
	return [anios && plural(anios, 'año', 'años'), resto && plural(resto, 'mes', 'meses')]
		.filter(Boolean)
		.join(' y ');
}

export function edad(nacimiento: Date | string | null, hoy: Date | string = new Date()) {
	if (!nacimiento) return null;
	return Math.floor(mesesEntre(fechaInput(nacimiento), fechaInput(hoy)) / 12);
}
