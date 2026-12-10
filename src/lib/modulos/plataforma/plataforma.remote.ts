import { command, form, query } from '$app/server';
import { requirePlataforma } from '$lib/server/auth/permissions';
import { ModulosEmpresaSchema, NuevaEmpresaSchema } from './plataforma.schema';
import { actualizarModulos, crearEmpresa, listarEmpresas } from './plataforma.server';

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

export const guardarModulosEmpresa = command(
	ModulosEmpresaSchema,
	async ({ empresa_id, modulos }) => {
		await requirePlataforma();
		await actualizarModulos(empresa_id, modulos);
		getEmpresasPlataforma().refresh();
	}
);
