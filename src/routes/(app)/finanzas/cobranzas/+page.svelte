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
	import { leerFiltrosRecibos } from '#lib/modulos/finanzas/filtros.ts';
	import { MONEDAS, NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { getRecibos } from '#lib/modulos/finanzas/cobranzas.remote.ts';
	import { ETIQUETA_MEDIO, TIPOS_MEDIO } from '#lib/modulos/finanzas/tipos.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const consulta = deRuta('/(app)/finanzas/cobranzas', () =>
		leerFiltrosRecibos(page.url.searchParams)
	);
	const recibos = $derived(await getRecibos(consulta()));
	type Recibo = (typeof recibos.data)[number];

	const medios = (recibo: Recibo) =>
		recibo.medios.map((tipo) => ETIQUETA_MEDIO[tipo as keyof typeof ETIQUETA_MEDIO]).join(' · ');
</script>

<Listado
	titulo="Cobranzas"
	datos={recibos.data}
	total={recibos.total}
	pagina={recibos.pagina}
	paginas={recibos.paginas}
	buscar="Buscar cliente, número o comprobante"
	vacio="Todavía no hay recibos"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('finanzas/cobranzas/nuevo')}>
				<Icono nombre="mas_simple" /> Nuevo recibo
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Medio"
			clave="medio"
			opciones={TIPOS_MEDIO.map((medio) => ({ valor: medio, etiqueta: ETIQUETA_MEDIO[medio] }))}
		/>
		<FiltroOpciones
			etiqueta="Moneda"
			clave="moneda"
			opciones={MONEDAS.map((moneda) => ({ valor: moneda, etiqueta: NOMBRE_MONEDA[moneda] }))}
		/>
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/finanzas/cobranzas/exportar" />
	{/snippet}
	{#snippet resumen()}
		{#each recibos.totales.filter((fila) => fila.importe) as fila (fila.moneda)}
			<span>
				{fila.moneda}:
				<strong class="text-base-content">{formatearMoneda(fila.importe, fila.moneda)}</strong>
			</span>
		{/each}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="numero" porDefecto="">Recibo</ColumnaOrden>
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		<ColumnaOrden clave="cliente" porDefecto="">Cliente</ColumnaOrden>
		<th>Medios</th>
		<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
		<th class="text-right">A cuenta</th>
	{/snippet}
	{#snippet row(recibo: Recibo)}
		<td>
			<a class="enlace-fila font-mono" href={resolve(`finanzas/cobranzas/${recibo.id}`)}>
				{recibo.codigo}
			</a>
			{#if recibo.comprobante_externo}
				<p class="secundario font-mono">{recibo.comprobante_externo}</p>
			{/if}
		</td>
		<td class="whitespace-nowrap text-suave">{formatearFecha(recibo.fecha)}</td>
		<td class="max-w-64 truncate">{recibo.cliente}</td>
		<td class="text-sm text-suave">
			{#if recibo.anulado}
				<span class="badge badge-soft badge-sm badge-error">Anulado</span>
			{:else}
				{medios(recibo)}
			{/if}
		</td>
		<td class={['numero font-medium', recibo.anulado && 'line-through opacity-50']}>
			{formatearMoneda(recibo.total, recibo.moneda)}
		</td>
		<td class="numero text-suave">
			{#if !recibo.anulado && recibo.total - recibo.imputado > 0.009}
				{formatearMoneda(recibo.total - recibo.imputado, recibo.moneda)}
			{/if}
		</td>
	{/snippet}
	{#snippet tarjeta(recibo: Recibo)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`finanzas/cobranzas/${recibo.id}`)}
		>
			<div class="min-w-0">
				<p class="font-mono font-medium">{recibo.codigo}</p>
				<p class="truncate text-sm">{recibo.cliente}</p>
				<p class="secundario">{formatearFecha(recibo.fecha)} · {medios(recibo)}</p>
			</div>
			<p class={['font-semibold tabular-nums', recibo.anulado && 'line-through opacity-50']}>
				{formatearMoneda(recibo.total, recibo.moneda)}
			</p>
		</a>
	{/snippet}
</Listado>
