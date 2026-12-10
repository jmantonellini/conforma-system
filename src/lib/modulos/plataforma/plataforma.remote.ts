import { command, form, query } from '$app/server';
import { env } from '$env/dynamic/private';
import { requirePlataforma } from '$lib/server/auth/permissions';
import { EdicionEmpresaSchema, NuevaEmpresaSchema } from './plataforma.schema';
import { actualizarEmpresa, crearEmpresa, listarEmpresas } from './plataforma.server';

export const getEmpresasPlataforma = query(async () => {
	await requirePlataforma();
	return listarEmpresas();
});

export type EmpresaPlataforma = Awaited<ReturnType<typeof getEmpresasPlataforma>>[number];

export const crearEmpresaPlataforma = form(NuevaEmpresaSchema, async (datos) => {
	await requirePlataforma();
	await crearEmpresa(datos);
	getEmpresasPlataforma().refresh();
});

export const guardarEmpresaPlataforma = command(
	EdicionEmpresaSchema,
	async ({ empresa_id, ...datos }) => {
		await requirePlataforma();
		await actualizarEmpresa(empresa_id, datos);
		getEmpresasPlataforma().refresh();
	}
);

export const getDominioPlataforma = query(async () => {
	await requirePlataforma();
	return env.DOMINIO_BASE?.trim().toLowerCase() || null;
});
