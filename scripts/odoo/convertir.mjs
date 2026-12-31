export const limpiar = (valor) =>
	String(valor ?? '')
		.replace(/\s+/g, ' ')
		.trim();

export const opcional = (valor, maximo = 4000) =>
	valor === false ? null : limpiar(valor).slice(0, maximo) || null;

export const clave = (valor) =>
	limpiar(valor)
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();

export function traducido(valor) {
	if (valor === null || valor === undefined || valor === false) return '';
	if (typeof valor !== 'object') return limpiar(valor);
	const idioma =
		['es_AR', 'es_419', 'es_ES'].find((codigo) => valor[codigo]) ??
		Object.keys(valor).find((codigo) => valor[codigo]);
	return idioma ? limpiar(valor[idioma]) : '';
}

export function textoPlano(valor) {
	if (!valor) return null;
	const texto = String(valor)
		.replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n')
		.replace(/<[^>]*>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.replace(/[ \t]+/g, ' ')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	return texto || null;
}

export function costoOdoo(valor) {
	if (typeof valor === 'number') return valor;
	if (!valor || typeof valor !== 'object') return 0;
	return Object.values(valor).reduce((mayor, costo) => Math.max(mayor, Number(costo) || 0), 0);
}

export const dia = (valor) => (valor ? new Date(`${valor}T12:00:00-03:00`) : null);

export const instante = (valor) =>
	valor ? new Date(`${String(valor).replace(' ', 'T').replace(/Z$/, '')}Z`) : null;

export function horas(valor) {
	const encontrado = String(valor ?? '')
		.replace(',', '.')
		.match(/\d+(\.\d+)?/);
	const numero = encontrado ? Number(encontrado[0]) : 0;
	return numero > 0 && numero <= 168 ? numero : null;
}

const ESTADOS = {
	draft: 'por_preparar',
	prepared: 'preparada',
	ready: 'preparada',
	confirmed: 'en_vehiculo',
	done: 'entregada',
	cancelled: 'anulada',
	cancel: 'anulada'
};

export function estadoEntrega(estado) {
	if (!Object.hasOwn(ESTADOS, estado)) throw new Error(`Estado de orden desconocido: ${estado}`);
	return ESTADOS[estado];
}

export const numeroDeOrden = (nombre) => {
	const encontrado = String(nombre ?? '').match(/(\d+)\s*$/);
	return encontrado ? Number(encontrado[1]) : null;
};

export function numerarOrdenes(ordenes, usados = []) {
	const ocupados = new Set(usados);
	const numeros = new Map();
	const pendientes = [];
	for (const orden of ordenes) {
		const numero = numeroDeOrden(orden.name);
		if (numero && !ocupados.has(numero)) {
			ocupados.add(numero);
			numeros.set(orden.id, numero);
		} else pendientes.push(orden);
	}
	let siguiente = Math.max(0, ...ocupados);
	for (const orden of pendientes) numeros.set(orden.id, ++siguiente);
	return numeros;
}

const NOMBRES = new Set(
	`adrian adriana agustin agustina alberto alejandra alejandro alfredo alicia ana andrea andres angel angela antonio ariel beatriz belen benjamin brenda bruno camila carina carla carlos carolina cecilia celeste cesar claudia claudio cristian cristina daiana daniel daniela dario david debora diego eduardo elena elias elsa emanuel emilia enrique ernesto esteban estela eugenia ezequiel fabian fabiana facundo federico fernanda fernando florencia francisco franco gabriel gabriela gaston gerardo gisela gladys gloria gonzalo graciela guadalupe guillermo gustavo hector hernan horacio hugo ignacio irene isabel ivan jacqueline javier jesica jessica joaquin jorge jose josefina juan juana julia julian julieta julio karen karina laura leandro leonardo lidia liliana lorena lucas lucia luciana luciano lucrecia luis luisa manuel marcela marcelo marcos margarita maria mariana mariano mariela marina mario marta martin martina matias mauricio mauro maximiliano melina mercedes micaela miguel milagros mirta monica nadia natalia nelida nicolas noelia nora norma olga omar oscar pablo paola patricia patricio paula pedro pilar ramon ramona raquel raul ricardo roberto rocio rodolfo rodrigo romina rosa roxana ruben sabrina salvador sandra santiago sebastian sergio silvana silvia sofia sol soledad sonia stella susana tamara teresa tomas valentina valeria vanesa vanina veronica vicente victor victoria viviana walter yamila yanina yesica yolanda zulma`.split(
		' '
	)
);

const esNombre = (palabra) => NOMBRES.has(clave(palabra).replace(/[^a-z]/g, ''));

export function apellidoPrimero(nombres) {
	let apellido = 0;
	let nombre = 0;
	for (const completo of nombres) {
		const palabras = limpiar(completo).split(' ');
		if (palabras.length < 2 || completo.includes(',')) continue;
		const inicio = esNombre(palabras[0]);
		const resto = palabras.slice(1).some(esNombre);
		if (inicio && !resto) nombre++;
		else if (!inicio && resto) apellido++;
		else if (inicio && resto && palabras.length > 2) nombre++;
	}
	return apellido > nombre;
}

export function separarNombre(completo, porDefecto) {
	const texto = limpiar(completo);
	const [apellido, nombre] = texto.split(',').map(limpiar);
	if (apellido && nombre) return { apellido, nombre };
	const palabras = limpiar(texto.replaceAll(',', ' ')).split(' ');
	if (palabras.length < 2) return { nombre: palabras[0] || 'Sin nombre', apellido: '-' };
	const inicio = esNombre(palabras[0]);
	const primeroDelResto = palabras.slice(1).findIndex(esNombre) + 1;
	if (inicio && !(porDefecto && primeroDelResto)) {
		let corte = 1;
		while (corte < palabras.length - 1 && esNombre(palabras[corte])) corte++;
		return {
			nombre: palabras.slice(0, corte).join(' '),
			apellido: palabras.slice(corte).join(' ')
		};
	}
	if (primeroDelResto) {
		return {
			apellido: palabras.slice(0, primeroDelResto).join(' '),
			nombre: palabras.slice(primeroDelResto).join(' ')
		};
	}
	return porDefecto
		? { apellido: palabras[0], nombre: palabras.slice(1).join(' ') }
		: { nombre: palabras.slice(0, -1).join(' '), apellido: palabras.at(-1) };
}

export function cuitUtil(valor) {
	const cuit = String(valor ?? '').replace(/\D/g, '');
	if (cuit.length !== 11) return null;
	const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
	const suma = pesos.reduce((total, peso, i) => total + peso * Number(cuit[i]), 0);
	const resto = suma % 11;
	const verificador = resto === 0 ? 0 : resto === 1 ? 9 : 11 - resto;
	return Number(cuit[10]) === verificador ? cuit : null;
}

export function coordenadas(latitud, longitud) {
	const valida =
		Number(latitud) && Number(longitud) && Math.abs(latitud) <= 90 && Math.abs(longitud) <= 180;
	return valida ? [Number(latitud), Number(longitud)] : [null, null];
}

export function separarAtributos(atributos) {
	const marca = atributos.find(({ atributo }) => clave(atributo) === 'marca')?.valor;
	const variante = atributos
		.filter(({ atributo }) => clave(atributo) !== 'marca')
		.map(({ valor }) => valor)
		.join(' · ');
	return { marca: marca || null, variante: variante || null };
}

export function repartidor(usados = []) {
	const ocupados = new Set(usados.map(clave));
	return (valor, separador = ' ') => {
		let candidato = valor;
		for (let i = 2; ocupados.has(clave(candidato)); i++) candidato = `${valor}${separador}${i}`;
		ocupados.add(clave(candidato));
		return candidato;
	};
}

const DIAS = {
	monday: 'lunes',
	tuesday: 'martes',
	wednesday: 'miércoles',
	thursday: 'jueves',
	friday: 'viernes',
	saturday: 'sábado',
	sunday: 'domingo'
};
const hora = (valor) => {
	const minutos = Math.round(Number(valor) * 60);
	return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
};
export const textoHorario = ({ day_of_week, start_time, end_time }, lugar) =>
	`${lugar}: ${DIAS[day_of_week] ?? day_of_week} de ${hora(start_time)} a ${hora(end_time)}`;

export function funcionesOdoo({ grupos, tieneLugares }) {
	const propio = (nombre) => grupos.has(`cleangroup_operations.group_cleangroup_supply_${nombre}`);
	if (grupos.has('base.group_system')) return ['admin'];
	const funciones = [];
	if (propio('manager') && grupos.has('stock.group_stock_manager')) funciones.push('logistica');
	else if (propio('order_user')) funciones.push('encargado');
	else if (propio('user') || tieneLugares) funciones.push('supervisor');
	if (grupos.has('hr.group_hr_user')) funciones.push('rrhh');
	return funciones.length ? funciones : ['consulta'];
}
