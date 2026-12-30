import { AsyncLocalStorage } from 'node:async_hooks';

export type ContextoEmpresa =
	| { tipo: 'empresa'; empresaId: number; sede: number | null }
	| { tipo: 'anonimo' }
	| { tipo: 'sistema' };

const almacen = new AsyncLocalStorage<ContextoEmpresa>();

export const contextoActual = (): ContextoEmpresa => almacen.getStore() ?? { tipo: 'sistema' };

type Tarea<T> = () => T | PromiseLike<T>;

const ejecutar = <T>(contexto: ContextoEmpresa, fn: Tarea<T>): Promise<T> =>
	almacen.run(contexto, async () => await fn());

export function conEmpresa<T>(empresaId: number, fn: Tarea<T>, sede: number | null = null) {
	if (!Number.isSafeInteger(empresaId) || empresaId <= 0) throw new Error('Empresa inválida');
	if (sede !== null && (!Number.isSafeInteger(sede) || sede < 0)) throw new Error('Sede inválida');
	return ejecutar({ tipo: 'empresa', empresaId, sede }, fn);
}

export const comoAnonimo = <T>(fn: Tarea<T>) => ejecutar({ tipo: 'anonimo' }, fn);

export const comoSistema = <T>(fn: Tarea<T>) => ejecutar({ tipo: 'sistema' }, fn);

export const ROL_APLICACION = 'conforma_app';

export function claveContexto(contexto: ContextoEmpresa) {
	if (contexto.tipo === 'empresa') return `empresa:${contexto.empresaId}:${contexto.sede ?? ''}`;
	return contexto.tipo;
}

const fijar = (empresa: number | string, sede: number | string) =>
	`SELECT set_config('app.empresa_id', '${empresa}', false), set_config('app.sede_id', '${sede}', false)`;

export function sentenciaContexto(contexto: ContextoEmpresa) {
	if (contexto.tipo === 'sistema') return `RESET ROLE; ${fijar('', '')}`;
	const valores =
		contexto.tipo === 'empresa' ? fijar(contexto.empresaId, contexto.sede ?? '') : fijar('', '');
	return `SET ROLE ${ROL_APLICACION}; ${valores}`;
}
