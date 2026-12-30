export const AVISO_TOPE = 0.8;

export type Tope = { tope: number; entregado: number; en_curso: number };
export type TopeVisible = { uso: number; importes: Tope | null };

const usado = ({ entregado, en_curso }: Tope) => entregado + en_curso;
export const usoTope = (tope: Tope) => usado(tope) / tope.tope;

export const topeVisible = (tope: Tope, importes: boolean): TopeVisible => ({
	uso: Math.round(usoTope(tope) * 1000) / 1000,
	importes: importes ? tope : null
});

export const nivelTope = (uso: number) =>
	uso > 1 ? 'excedido' : uso >= AVISO_TOPE ? 'cerca' : null;

export const porcentajeTope = (uso: number) =>
	`${uso > 1 ? Math.max(101, Math.round(uso * 100)) : Math.floor(uso * 100)}%`;
