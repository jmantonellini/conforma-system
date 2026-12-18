<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		BotonExportar,
		Can,
		ColumnaOrden,
		EstadoBadge,
		FiltroOpciones,
		FiltroPeriodo,
		Highlight,
		Icono,
		Listado,
		parametro
	} from '#lib/ui/index.ts';
	import { MONEDAS, NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { FILTRO_COBRO_PEDIDOS, FILTRO_ENTREGA_PEDIDOS } from '#lib/modulos/pedidos/tipos.ts';
	import { diasHasta, fechaRelativa, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import {
		ETIQUETA_TIPO_TRABAJO,
		TIPOS_TRABAJO,
		TIPO_TRABAJO_COLOR
	} from '#lib/modulos/ventas/trabajo.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'pedidos');
	const busqueda = $derived(parametro('search'));

	type Pedido = (typeof data.pedidos)[number];

	function entrega(pedido: Pedido) {
		if (pedido.fecha_entrega_real) return { texto: 'Entregado', clase: 'text-success' };
		if (!pedido.fecha_entrega || pedido.estado_final) return null;
		const dias = diasHasta(pedido.fecha_entrega);
		const texto =
			dias < 0
				? `Vencido · ${fechaRelativa(pedido.fecha_entrega)}`
				: fechaRelativa(pedido.fecha_entrega);
		return { texto, clase: dias < 0 ? 'text-error' : dias <= 3 ? 'text-warning' : 'secundario' };
	}

	function cobro(pedido: Pedido) {
		const total = pedido.total ?? 0;
		const saldo = total - (pedido.pagado ?? 0);
		if (!total) return null;
		if (saldo <= 0) return { texto: 'Pagado', clase: 'text-success' };
		if (!pedido.pagado) return { texto: 'Sin cobrar', clase: 'secundario' };
		return { texto: `Saldo ${formatearMoneda(saldo, pedido.moneda)}`, clase: 'text-warning' };
	}
</script>

<Listado
	titulo="Pedidos"
	datos={data.pedidos}
	total={data.total}
	pagina={data.currentPage}
	paginas={data.totalPages}
	buscar="Número o cliente..."
	vacio="No hay pedidos para estos filtros"
>
	{#snippet acciones()}
		{#if veImportes}
			<Can modulo="pedidos" accion="create">
				<a class="btn btn-primary btn-sm" href={resolve('pedidos/crear')}>
					<Icono nombre="mas_simple" /> Nuevo pedido
				</a>
			</Can>
		{/if}
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Estado"
			clave="estado"
			opciones={data.estados.map((estado) => ({
				valor: String(estado.id),
				etiqueta: estado.nombre,
				color: estado.color
			}))}
		/>
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Entrega"
			clave="entrega"
			multiple={false}
			opciones={[...FILTRO_ENTREGA_PEDIDOS]}
		/>
		{#if veImportes}
			<FiltroOpciones
				etiqueta="Cobro"
				clave="cobro"
				multiple={false}
				opciones={[...FILTRO_COBRO_PEDIDOS]}
			/>
		{/if}
		<FiltroOpciones
			etiqueta="Tipo"
			clave="tipo"
			opciones={TIPOS_TRABAJO.map((tipo) => ({
				valor: tipo,
				etiqueta: ETIQUETA_TIPO_TRABAJO[tipo]
			}))}
		/>
		<FiltroOpciones
			etiqueta="Moneda"
			clave="moneda"
			opciones={MONEDAS.map((moneda) => ({ valor: moneda, etiqueta: NOMBRE_MONEDA[moneda] }))}
		/>
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/pedidos/exportar" />
	{/snippet}
	{#snippet resumen()}
		{#if veImportes}
			{#each data.totales.filter((fila) => fila.importe) as fila (fila.moneda)}
				<span>
					{fila.moneda}:
					<strong class="text-base-content">{formatearMoneda(fila.importe, fila.moneda)}</strong>
					{#if fila.saldo > 0.005}
						· saldo <strong class="text-warning">{formatearMoneda(fila.saldo, fila.moneda)}</strong>
					{/if}
				</span>
			{/each}
		{/if}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="pedido" porDefecto="">Pedido</ColumnaOrden>
		<ColumnaOrden clave="cliente" porDefecto="">Cliente</ColumnaOrden>
		<th class="hidden lg:table-cell">Artículos</th>
		<ColumnaOrden clave="estado" porDefecto="">Estado</ColumnaOrden>
		<th class="hidden md:table-cell">Producción</th>
		{#if veImportes}
			<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
		{/if}
		<ColumnaOrden clave="entrega" porDefecto="">Entrega</ColumnaOrden>
	{/snippet}
	{#snippet row(pedido: Pedido)}
		{@const aviso = entrega(pedido)}
		{@const pago = veImportes ? cobro(pedido) : null}
		{@const unidades = pedido.unidades}
		<td>
			<a class="enlace-fila font-mono" href={resolve(`pedidos/${pedido.id}`)}>
				<Highlight text={pedido.numero_pedido} query={busqueda} />
			</a>
			<p class="secundario">{formatearFecha(pedido.fecha_pedido)}</p>
			{#if pedido.tipo_trabajo !== 'fabricacion'}
				<span class={['badge badge-soft badge-xs', TIPO_TRABAJO_COLOR[pedido.tipo_trabajo]]}>
					{ETIQUETA_TIPO_TRABAJO[pedido.tipo_trabajo]}
				</span>
			{/if}
		</td>
		<td class="max-w-48">
			<p class="truncate font-medium">
				<Highlight text={pedido.cliente_nombre || '-'} query={busqueda} />
			</p>
			{#if pedido.distribuidor_nombre}
				<p class="secundario truncate">vía {pedido.distribuidor_nombre}</p>
			{/if}
		</td>
		<td class="hidden max-w-56 lg:table-cell">
			{#if pedido.primer_articulo}
				<p class="truncate">{pedido.primer_articulo}</p>
				<p class="secundario">
					{pedido.articulos}
					{pedido.articulos === 1 ? 'unidad' : 'unidades'}
				</p>
			{:else}
				<span class="secundario">Sin artículos</span>
			{/if}
		</td>
		<td>
			<EstadoBadge
				class="badge-sm"
				estado={{ nombre: pedido.estado_nombre, color: pedido.estado_color }}
			/>
			{#if pedido.envio_retenido}
				<p class="mt-1 text-xs font-medium text-warning">No enviar</p>
			{:else if pedido.listo_para_enviar}
				<p class="mt-1 text-xs font-medium text-success">Listo para enviar</p>
			{/if}
		</td>
		<td class="hidden md:table-cell">
			{#if unidades?.total}
				<div class="flex items-center gap-2">
					<progress
						class={[
							'progress w-16',
							unidades.terminadas === unidades.total ? 'progress-success' : 'progress-primary'
						]}
						value={unidades.terminadas}
						max={unidades.total}
					></progress>
					<span class="text-xs text-suave tabular-nums">
						{unidades.terminadas}/{unidades.total}
					</span>
				</div>
			{:else}
				<span class="secundario">Sin órdenes</span>
			{/if}
		</td>
		{#if veImportes}
			<td class="numero">
				<span class="font-medium">{formatearMoneda(pedido.total, pedido.moneda)}</span>
				{#if pago}<p class={['text-xs font-medium', pago.clase]}>{pago.texto}</p>{/if}
			</td>
		{/if}
		<td class="whitespace-nowrap">
			{formatearFecha(pedido.fecha_entrega_real ?? pedido.fecha_entrega)}
			{#if aviso}<p class={['text-xs font-medium', aviso.clase]}>{aviso.texto}</p>{/if}
			{#if pedido.faltan_entrega.length && !pedido.estado_final}
				<p class="flex items-center gap-1 text-xs font-medium text-warning">
					<Icono nombre="camion" class="size-3.5" /> Sin datos de entrega
				</p>
			{/if}
		</td>
	{/snippet}
</Listado>
