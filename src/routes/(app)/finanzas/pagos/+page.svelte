<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		BotonExportar,
		Can,
		ColumnaOrden,
		FiltroOpciones,
		FiltroPeriodo,
		Icono,
		Listado,
		deRuta
	} from '#lib/ui/index.ts';
	import { leerFiltrosOrdenesPago } from '#lib/modulos/finanzas/filtros.ts';
	import { MONEDAS, NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { getOrdenesPago } from '#lib/modulos/finanzas/pagos.remote.ts';
	import {
		ETIQUETA_MEDIO_PAGO,
		TIPOS_MEDIO_PAGO,
		type TipoMedioPago
	} from '#lib/modulos/finanzas/tipos.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const consulta = deRuta('/(app)/finanzas/pagos', () =>
		leerFiltrosOrdenesPago(page.url.searchParams)
	);
	const ordenes = $derived(await getOrdenesPago(consulta()));
	type Orden = (typeof ordenes.data)[number];

	const medios = (orden: Orden) =>
		orden.medios
			.filter((tipo) => tipo !== 'retencion')
			.map((tipo) => ETIQUETA_MEDIO_PAGO[tipo as TipoMedioPago])
			.join(' · ');
</script>

<Listado
	titulo="Pagos a proveedores"
	datos={ordenes.data}
	total={ordenes.total}
	pagina={ordenes.pagina}
	paginas={ordenes.paginas}
	buscar="Buscar proveedor o número"
	vacio="Todavía no hay órdenes de pago"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('finanzas/pagos/nueva')}>
				<Icono nombre="mas_simple" /> Nueva orden de pago
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Medio"
			clave="medio"
			opciones={TIPOS_MEDIO_PAGO.map((medio) => ({
				valor: medio,
				etiqueta: ETIQUETA_MEDIO_PAGO[medio]
			}))}
		/>
		<FiltroOpciones
			etiqueta="Moneda"
			clave="moneda"
			opciones={MONEDAS.map((moneda) => ({ valor: moneda, etiqueta: NOMBRE_MONEDA[moneda] }))}
		/>
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/finanzas/pagos/exportar" />
	{/snippet}
	{#snippet resumen()}
		{#each ordenes.totales.filter((fila) => fila.importe) as fila (fila.moneda)}
			<span>
				{fila.moneda}:
				<strong class="text-base-content">{formatearMoneda(fila.importe, fila.moneda)}</strong>
			</span>
		{/each}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="numero" porDefecto="">Orden</ColumnaOrden>
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		<ColumnaOrden clave="proveedor" porDefecto="">Proveedor</ColumnaOrden>
		<th>Medios</th>
		<th class="text-right">Retención</th>
		<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
	{/snippet}
	{#snippet row(orden: Orden)}
		<td>
			<a class="enlace-fila font-mono" href={resolve(`finanzas/pagos/${orden.id}`)}>
				{orden.codigo}
			</a>
		</td>
		<td class="whitespace-nowrap text-suave">{formatearFecha(orden.fecha)}</td>
		<td class="max-w-64 truncate">{orden.proveedor}</td>
		<td class="text-sm text-suave">
			{#if orden.anulado}
				<span class="badge badge-soft badge-sm badge-error">Anulada</span>
			{:else}
				{medios(orden)}
			{/if}
		</td>
		<td class="numero text-suave">
			{orden.retenido ? formatearMoneda(orden.retenido, orden.moneda) : ''}
		</td>
		<td class={['numero font-medium', orden.anulado && 'line-through opacity-50']}>
			{formatearMoneda(orden.total, orden.moneda)}
		</td>
	{/snippet}
	{#snippet tarjeta(orden: Orden)}
		<a class="flex items-start justify-between gap-3" href={resolve(`finanzas/pagos/${orden.id}`)}>
			<div class="min-w-0">
				<p class="font-mono font-medium">{orden.codigo}</p>
				<p class="truncate text-sm">{orden.proveedor}</p>
				<p class="secundario">{formatearFecha(orden.fecha)} · {medios(orden)}</p>
			</div>
			<p class={['font-semibold tabular-nums', orden.anulado && 'line-through opacity-50']}>
				{formatearMoneda(orden.total, orden.moneda)}
			</p>
		</a>
	{/snippet}
</Listado>
