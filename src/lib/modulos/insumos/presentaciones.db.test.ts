import { expect, it } from 'vitest';
import {
	conBaseDePrueba,
	crearInsumoDePrueba,
	crearProveedorDePrueba
} from '#lib/server/db/prueba.ts';
import { comoEmpresa } from '#lib/server/db/prueba-datos.ts';
import { insumo_presentaciones } from '#lib/server/db/schema/index.ts';
import {
	eliminarPresentacionTx,
	guardarPresentacionTx,
	listarPresentaciones
} from './presentaciones.server';
import {
	guardarProveedorInsumoTx,
	proveedoresDeInsumo,
	quitarProveedorInsumoTx
} from './proveedores.server';

const rollo = { nombre: 'Rollo', factor: 50, activo: true };

it('no repite presentaciones en un insumo y las borra', () =>
	conBaseDePrueba(async ({ tx }) => {
		const insumo = await crearInsumoDePrueba(tx);
		await guardarPresentacionTx(tx, { ...rollo, insumo_id: insumo.id });
		await expect(
			guardarPresentacionTx(tx, { ...rollo, insumo_id: insumo.id })
		).rejects.toMatchObject({ status: 400 });
		const [{ id }] = await listarPresentaciones(tx);
		await guardarPresentacionTx(tx, { ...rollo, id, factor: 60, insumo_id: insumo.id });
		expect(await listarPresentaciones(tx)).toMatchObject([{ id, factor: 60 }]);
		expect(await eliminarPresentacionTx(tx, id)).toBe(insumo.id);
		expect(await listarPresentaciones(tx)).toEqual([]);
	}));

it('mantiene un proveedor preferido y oculta el precio sin permiso', () =>
	conBaseDePrueba(async ({ tx }) => {
		const insumo = await crearInsumoDePrueba(tx);
		const uno = await crearProveedorDePrueba(tx);
		const dos = await crearProveedorDePrueba(tx);
		const datos = {
			insumo_id: insumo.id,
			codigo_proveedor: '',
			ultimo_precio: 9,
			moneda: 'ARS' as const,
			preferido: false
		};
		await guardarProveedorInsumoTx(tx, { ...datos, proveedor_id: uno.id }, true);
		await guardarProveedorInsumoTx(tx, { ...datos, proveedor_id: dos.id }, false);
		await expect(
			guardarProveedorInsumoTx(tx, { ...datos, proveedor_id: uno.id }, true)
		).rejects.toMatchObject({ status: 400 });
		const filas = await proveedoresDeInsumo(tx, insumo.id, true);
		expect(filas.map((f) => [f.proveedor_id, f.preferido, f.ultimo_precio])).toEqual([
			[uno.id, true, 9],
			[dos.id, false, null]
		]);
		expect((await proveedoresDeInsumo(tx, insumo.id, false))[0].ultimo_precio).toBeNull();
		expect(await quitarProveedorInsumoTx(tx, filas[0].id)).toBe(insumo.id);
		expect(await proveedoresDeInsumo(tx, insumo.id, true)).toMatchObject([
			{ proveedor_id: dos.id, preferido: true }
		]);
	}));

it('no toca presentaciones ni proveedores de otra empresa', () =>
	conBaseDePrueba(async ({ tx, empresa, ajena }) => {
		const otro = await comoEmpresa(tx, ajena, empresa, async () => {
			const insumo = await crearInsumoDePrueba(tx);
			const [presentacion] = await tx
				.insert(insumo_presentaciones)
				.values({ ...rollo, insumo_id: insumo.id })
				.returning();
			const proveedor = await crearProveedorDePrueba(tx);
			await guardarProveedorInsumoTx(
				tx,
				{
					insumo_id: insumo.id,
					proveedor_id: proveedor.id,
					codigo_proveedor: '',
					moneda: 'ARS',
					preferido: true
				},
				true
			);
			const [fila] = await proveedoresDeInsumo(tx, insumo.id, true);
			return { insumo, presentacion, proveedor, fila };
		});
		const propio = await crearInsumoDePrueba(tx);
		const datos = {
			insumo_id: propio.id,
			codigo_proveedor: '',
			moneda: 'ARS' as const,
			preferido: false
		};
		await expect(
			guardarPresentacionTx(tx, { ...rollo, insumo_id: otro.insumo.id })
		).rejects.toMatchObject({ status: 404 });
		await expect(
			guardarPresentacionTx(tx, { ...rollo, id: otro.presentacion.id, insumo_id: propio.id })
		).rejects.toMatchObject({ status: 404 });
		await expect(
			guardarProveedorInsumoTx(tx, { ...datos, proveedor_id: otro.proveedor.id }, true)
		).rejects.toMatchObject({ status: 404 });
		const proveedor = await crearProveedorDePrueba(tx);
		await expect(
			guardarProveedorInsumoTx(
				tx,
				{ ...datos, proveedor_id: proveedor.id, presentacion_id: otro.presentacion.id },
				true
			)
		).rejects.toMatchObject({ status: 400 });
		await expect(quitarProveedorInsumoTx(tx, otro.fila.id)).rejects.toMatchObject({
			status: 404
		});
		expect(await eliminarPresentacionTx(tx, otro.presentacion.id)).toBeUndefined();
		expect(await proveedoresDeInsumo(tx, otro.insumo.id, true)).toEqual([]);
		await comoEmpresa(tx, ajena, empresa, async () => {
			expect(await listarPresentaciones(tx)).toHaveLength(1);
		});
	}));
