import { error } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as subirAdjuntos } from './adjuntos/+server';
import { POST as entregar } from './entregas/[id=entero]/entrega/+server';
import { POST as importarContactos } from './contactos/importar/+server';
import { POST as importarInsumos } from './insumos/importar/+server';

const acceso = vi.hoisted(() => ({ sesion: false, importes: false, pedidos: [] as string[] }));

vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/auth/permissions.ts', () => {
	const pedir = (nombre: string, concedido: () => boolean) => {
		acceso.pedidos.push(nombre);
		if (!acceso.sesion) error(401, 'No autorizado');
		if (!concedido()) error(403, 'Sin permiso');
	};
	return {
		requireUsuario: async () => pedir('usuario', () => true),
		requireAlguno: async (opciones: [string, string][]) =>
			pedir(opciones.map((opcion) => opcion.join('.')).join(' | '), () => true),
		tienePermiso: async () => true,
		requirePermission: async (modulo: string, accion: string) =>
			pedir(`${modulo}.${accion}`, () => true),
		requireImportes: async (modulo: string) => pedir(`${modulo}.importes`, () => acceso.importes)
	};
});

const formData = vi.fn();
const llamar = (ruta: (evento: never) => Promise<Response>) =>
	ruta({ request: { formData } } as never);

beforeEach(() => {
	Object.assign(acceso, { sesion: false, importes: false, pedidos: [] });
	formData.mockReset();
});

describe('rutas que reciben archivos', () => {
	it.each([
		['insumos.create', importarInsumos],
		['contactos.create', importarContactos],
		['usuario', subirAdjuntos],
		['entregas.edit | entregas.preparar', entregar]
	])('sin sesión no leen el cuerpo (%s)', async (permiso, ruta) => {
		await expect(llamar(ruta)).rejects.toMatchObject({ status: 401 });
		expect(acceso.pedidos).toEqual([permiso]);
		expect(formData).not.toHaveBeenCalled();
	});

	it('importar insumos también pide ver importes', async () => {
		acceso.sesion = true;
		await expect(llamar(importarInsumos)).rejects.toMatchObject({ status: 403 });
		expect(acceso.pedidos).toEqual(['insumos.create', 'insumos.importes']);
		expect(formData).not.toHaveBeenCalled();
	});
});
