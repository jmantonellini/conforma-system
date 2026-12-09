import { AsyncLocalStorage } from 'node:async_hooks';

export type ContextoEmpresa =
	{ tipo: 'empresa'; empresaId: number } | { tipo: 'anonimo' } | { tipo: 'sistema' };

const almacen = new AsyncLocalStorage<ContextoEmpresa>();

export const contextoActual = (): ContextoEmpresa => almacen.getStore() ?? { tipo: 'sistema' };

type Tarea<T> = () => T | PromiseLike<T>;

const ejecutar = <T>(contexto: ContextoEmpresa, fn: Tarea<T>): Promise<T> =>
	almacen.run(contexto, async () => await fn());

export function conEmpresa<T>(empresaId: number, fn: Tarea<T>) {
	if (!Number.isSafeInteger(empresaId) || empresaId <= 0) throw new Error('Empresa inválida');
	return ejecutar({ tipo: 'empresa', empresaId }, fn);
}

export const comoAnonimo = <T>(fn: Tarea<T>) => ejecutar({ tipo: 'anonimo' }, fn);

export const comoSistema = <T>(fn: Tarea<T>) => ejecutar({ tipo: 'sistema' }, fn);

export const ROL_APLICACION = 'conforma_app';

export function claveContexto(contexto: ContextoEmpresa) {
	if (contexto.tipo === 'empresa') return `empresa:${contexto.empresaId}`;
	return contexto.tipo;
}

export function sentenciaContexto(contexto: ContextoEmpresa) {
	if (contexto.tipo === 'sistema')
		return `RESET ROLE; SELECT set_config('app.empresa_id', '', false)`;
	const empresa = contexto.tipo === 'empresa' ? String(contexto.empresaId) : '';
	return `SET ROLE ${ROL_APLICACION}; SELECT set_config('app.empresa_id', '${empresa}', false)`;
}
