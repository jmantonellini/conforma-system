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
	import { leerFiltrosCompras } from '#lib/modulos/finanzas/filtros.ts';
	import { MONEDAS, NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { getComprobantes } from '#lib/modulos/finanzas/compras.remote.ts';
	import {
		CATEGORIAS_COMPRA,
		ETIQUETA_CATEGORIA,
		esNotaCredito
	} from '#lib/modulos/finanzas/tipos.ts';
	import { diasHasta, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const consulta = deRuta('/(app)/finanzas/compras', () =>
		leerFiltrosCompras(page.url.searchParams)
	);
	const datos = $derived(await getComprobantes(consulta()));
	type Fila = (typeof datos.data)[number];

	function vencimiento(fila: Fila) {
		if (!fila.fecha_vencimiento || fila.saldo <= 0.009 || fila.anulado) return null;
		const dias = diasHasta(fila.fecha_vencimiento);
		if (dias < 0) return { texto: `vencida hace ${-dias} d`, clase: 'text-error' };
		if (dias <= 7)
			return { texto: dias === 0 ? 'vence hoy' : `vence en ${dias} d`, clase: 'text-warning' };
		return null;
	}
</script>

<Listado
	titulo="Compras"
	datos={datos.data}
	total={datos.total}
	pagina={datos.pagina}
	paginas={datos.paginas}
	buscar="Buscar proveedor, número o detalle"
	vacio="No hay comprobantes en esta vista"
>
	{#snippet acciones()}
		<Can modulo="finanzas" accion="create">
			<a class="btn btn-sm" href={resolve('finanzas/pagos/nueva')}>Nueva orden de pago</a>
			<a class="btn btn-primary btn-sm" href={resolve('finanzas/compras/nuevo')}>
				<Icono nombre="mas_simple" /> Cargar comprobante
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Situación"
			clave="estado"
			multiple={false}
			opciones={[
				{ valor: 'pendientes', etiqueta: 'A pagar' },
				{ valor: 'vencidos', etiqueta: 'Vencidos' }
			]}
		/>
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Categoría"
			clave="categoria"
			opciones={CATEGORIAS_COMPRA.map((categoria) => ({
				valor: categoria,
				etiqueta: ETIQUETA_CATEGORIA[categoria]
			}))}
		/>
		<FiltroOpciones
			etiqueta="Moneda"
			clave="moneda"
			opciones={MONEDAS.map((moneda) => ({ valor: moneda, etiqueta: NOMBRE_MONEDA[moneda] }))}
		/>
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/finanzas/compras/exportar" />
	{/snippet}
	{#snippet resumen()}
		<span>
			A pagar
			<strong class="text-base-content">{formatearMoneda(datos.totales.pendiente, 'ARS')}</strong>
		</span>
		{#if datos.totales.vencido}
			<span class="text-error">vencido {formatearMoneda(datos.totales.vencido, 'ARS')}</span>
		{/if}
		{#if datos.totales.proximos}
			<span>próximos 7 días {formatearMoneda(datos.totales.proximos, 'ARS')}</span>
		{/if}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		<ColumnaOrden clave="comprobante" porDefecto="">Comprobante</ColumnaOrden>
		<ColumnaOrden clave="proveedor" porDefecto="">Proveedor</ColumnaOrden>
		<th>Categoría</th>
		<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
		<ColumnaOrden clave="saldo" porDefecto="" class="text-right">Saldo</ColumnaOrden>
	{/snippet}
	{#snippet row(fila: Fila)}
		{@const aviso = vencimiento(fila)}
		<td class="whitespace-nowrap text-suave">{formatearFecha(fila.fecha)}</td>
		<td>
			<a
				class="enlace-fila font-mono whitespace-nowrap"
				href={resolve(`finanzas/compras/${fila.id}`)}
			>
				{fila.codigo}
			</a>
			{#if fila.anulado}
				<span class="badge badge-soft badge-xs badge-error">Anulado</span>
			{/if}
		</td>
		<td>
			<p class="max-w-60 truncate">{fila.proveedor}</p>
			{#if fila.descripcion}<p class="secundario max-w-60 truncate">{fila.descripcion}</p>{/if}
		</td>
		<td class="text-sm text-suave">{ETIQUETA_CATEGORIA[fila.categoria]}</td>
		<td class={['numero', fila.anulado && 'line-through opacity-50']}>
			{esNotaCredito(fila.tipo) ? '−' : ''}{formatearMoneda(fila.total, fila.moneda)}
		</td>
		<td class="numero">
			{#if !fila.anulado && fila.saldo > 0.009}
				<p class="font-medium">{formatearMoneda(fila.saldo, fila.moneda)}</p>
				{#if aviso}<p class={['text-xs', aviso.clase]}>{aviso.texto}</p>{/if}
			{:else if !fila.anulado}
				<span class="badge badge-soft badge-sm badge-success">
					{esNotaCredito(fila.tipo) ? 'Aplicada' : 'Pagada'}
				</span>
			{/if}
		</td>
	{/snippet}
</Listado>
