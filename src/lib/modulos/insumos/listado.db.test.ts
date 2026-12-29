import { expect, it, vi } from 'vitest';
import { crearInsumoDePrueba, crearProveedorDePrueba } from '#lib/server/db/prueba.ts';
import { comoEmpresa, conDb } from '#lib/server/db/prueba-datos.ts';
import { categorias_insumos, insumo_proveedores } from '#lib/server/db/schema/index.ts';
import { listarInsumos } from './insumos.server';
import { registrarMovimientoInsumoTx } from './inventario.server';

vi.mock('#lib/server/db/index.ts', async (importar) =>
	(await import('#lib/server/db/prueba-mock.ts')).baseEnTransaccion(importar)
);

it('lista insumos con proveedor habitual, categoría y stock, sin mezclar empresas', () =>
	conDb(async ({ tx, empresa, ajena }) => {
		await comoEmpresa(tx, ajena, empresa, () => crearInsumoDePrueba(tx));
		const [categoria] = await tx.insert(categorias_insumos).values({ nombre: 'Telas' }).returning();
		const solo = await crearInsumoDePrueba(tx, { nombre: 'Zinc' });
		const completo = await crearInsumoDePrueba(tx, {
			nombre: 'Lona',
			marca: 'Acme',
			costo_unitario: 12.5,
			categoria_id: categoria.id
		});
		const habitual = await crearProveedorDePrueba(tx);
		const otro = await crearProveedorDePrueba(tx);
		await tx.insert(insumo_proveedores).values([
			{ insumo_id: completo.id, proveedor_id: otro.id },
			{ insumo_id: completo.id, proveedor_id: habitual.id, preferido: true }
		]);
		await registrarMovimientoInsumoTx(tx, {
			insumo_id: completo.id,
			tipo: 'ingreso',
			cantidad: 7,
			motivo: 'Compra',
			empleado_id: empresa.empleado.id,
			usuario_id: empresa.usuario.id
		});
		const { data, total } = await listarInsumos({}, true);
		expect(total).toBe(2);
		expect(data).toMatchObject([
			{
				id: completo.id,
				nombre: 'Lona · Acme',
				costo_unitario: 12.5,
				categoria: { id: categoria.id, nombre: 'Telas' },
				proveedor: { id: habitual.id },
				controla_stock: true,
				stock: 7
			},
			{ id: solo.id, nombre: 'Zinc', categoria: null, proveedor: { id: null }, stock: 0 }
		]);
		const sinImportes = await listarInsumos({ search: 'lona' }, false);
		expect(sinImportes.data.map((i) => [i.id, i.costo_unitario])).toEqual([[completo.id, null]]);
	}));
