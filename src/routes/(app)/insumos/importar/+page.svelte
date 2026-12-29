<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { ImportarExcel } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { importarInsumos } from '#lib/modulos/insumos/insumos.remote.ts';
	import { formatearDosDecimales, formatearMoneda } from '#lib/utils/precios.ts';

	type ImportacionFila = {
		codigo: string;
		nombre: string;
		marca?: string;
		variante?: string;
		tipo: string;
		unidad: string;
		costo_unitario: number;
		flete_porcentaje?: number;
		categoria?: string;
		proveedor?: string;
		observaciones?: string;
		activo?: boolean;
	};

	function confirmar(filas: ImportacionFila[]) {
		intentar({ error: () => 'No se pudo importar el listado' }, async () => {
			const resultado = await importarInsumos(filas);
			toast.success(`${resultado.cantidad} insumos importados`);
			goto(resolve('insumos'));
		});
	}
</script>

<ImportarExcel modulo="insumos" etiqueta="Insumos" listos="filas listas" {confirmar}>
	{#snippet ayuda()}
		Columnas requeridas: código, descripción, tipo, unidad y costo unitario. Marca, variante,
		categoría, proveedor y flete (%) son opcionales. El costo va sin flete: se suma al importar. Si
		falta la columna de flete o la de activo, los insumos existentes conservan lo que tenían. Usá
		códigos o nombres; no necesitás conocer IDs.
	{/snippet}
	{#snippet cabecera()}
		<th>Código</th><th>Descripción</th><th>Marca</th><th>Variante</th><th> Tipo </th><th>
			Unidad
		</th><th> Costo base </th><th>Flete</th><th>Costo final</th><th> Categoría </th><th>
			Proveedor
		</th>
	{/snippet}
	{#snippet celdas(fila: ImportacionFila)}
		<td>{fila.codigo}</td><td>{fila.nombre}</td><td>{fila.marca || '-'}</td><td>
			{fila.variante || '-'}
		</td><td>{fila.tipo}</td><td>
			{fila.unidad}
		</td><td>{formatearMoneda(fila.costo_unitario)}</td><td>
			{fila.flete_porcentaje === undefined
				? '-'
				: `${formatearDosDecimales(fila.flete_porcentaje)}%`}
		</td><td>
			{fila.flete_porcentaje === undefined
				? '-'
				: formatearMoneda(fila.costo_unitario * (1 + fila.flete_porcentaje / 100))}
		</td><td>{fila.categoria || '-'}</td><td>{fila.proveedor || '-'}</td>
	{/snippet}
</ImportarExcel>
