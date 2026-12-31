type Texto = string | null;
export function traducido(valor: unknown): string;
export function textoPlano(valor: unknown): Texto;
export function costoOdoo(valor: unknown): number;
export function instante(valor: unknown): Date | null;
export function horas(valor: unknown): number | null;
export function estadoEntrega(estado: string): string;
export function numerarOrdenes(
	ordenes: { id: number; name: string }[],
	usados?: number[]
): Map<number, number>;
export function apellidoPrimero(nombres: string[]): boolean;
export function separarNombre(
	completo: string,
	porDefecto: boolean
): { nombre: string; apellido: string };
export function cuitUtil(valor: unknown): Texto;
export function coordenadas(
	latitud: number | null,
	longitud: number | null
): [number, number] | [null, null];
export function separarAtributos(atributos: { atributo: string; valor: string }[]): {
	marca: Texto;
	variante: Texto;
};
export function repartidor(usados?: string[]): (valor: string, separador?: string) => string;
export function textoHorario(
	horario: { day_of_week: string; start_time: number; end_time: number },
	lugar: string
): string;
export function funcionesOdoo(usuario: { grupos: Set<string>; tieneLugares: boolean }): string[];
