export type EstadoReposicion = 'reponer' | 'pedido' | 'cubierto';

export const ESTADOS_REPOSICION: Record<EstadoReposicion, string> = {
	reponer: 'Para pedir',
	pedido: 'Ya pedido',
	cubierto: 'Con stock'
};

export const redondearCantidad = (valor: number) => Number(valor.toFixed(4));

const multiplosNecesarios = (cantidad: number, multiplo: number) =>
	Math.ceil(redondearCantidad(cantidad / multiplo));

export function calcularReposicion({
	stock,
	enCamino,
	minimo,
	maximo,
	multiplo
}: {
	stock: number;
	enCamino: number;
	minimo: number;
	maximo: number;
	multiplo: number;
}): { estado: EstadoReposicion; sugerido: number } {
	if (stock >= minimo) return { estado: 'cubierto', sugerido: 0 };
	if (redondearCantidad(stock + enCamino) >= minimo) return { estado: 'pedido', sugerido: 0 };
	return {
		estado: 'reponer',
		sugerido: redondearCantidad(multiplosNecesarios(maximo - stock - enCamino, multiplo) * multiplo)
	};
}

export const bultosPara = (cantidad: number, factor: number) =>
	factor === 1 ? cantidad : multiplosNecesarios(cantidad, factor);
