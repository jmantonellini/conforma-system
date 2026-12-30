<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		BotonExportar,
		Can,
		ColumnaOrden,
		EstadoBadge,
		FiltroOpciones,
		FiltroPeriodo,
		Icono,
		Listado,
		parametro,
		deRuta
	} from '#lib/ui/index.ts';
	import ConfigFacturacionDialog from '#lib/modulos/finanzas/componentes/ConfigFacturacionDialog.svelte';
	import { getConfigFacturacion, getFacturas } from '#lib/modulos/finanzas/facturas.remote.ts';
	import { page } from '$app/state';
	import {
		CLASES_FACTURA,
		ESTADO_FACTURA,
		ORDEN_FACTURAS,
		claseFactura,
		type ClaseFactura
	} from '#lib/modulos/finanzas/tipos.ts';
	import { idsUrl, opcionUrl, ordenUrl } from '#lib/utils/filtros-url.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const ETIQUETA_CLASE: Record<Exclude<ClaseFactura, 'todas'>, string> = {
		factura: 'Facturas',
		credito: 'Notas de crédito',
		debito: 'Notas de débito',
		sin_cae: 'Sin CAE'
	};

	const consulta = deRuta('/(app)/finanzas/facturas', () => ({
		busqueda: parametro('search'),
		clase: opcionUrl(page.url.searchParams, 'clase', CLASES_FACTURA) ?? ('todas' as const),
		fecha: parametro('fecha') || undefined,
		puntos: idsUrl(page.url.searchParams, 'sede'),
		...ordenUrl(page.url.searchParams, ORDEN_FACTURAS),
		pagina: Number(parametro('page', '1')) || 1
	}));
	const [facturas, config] = $derived(
		await Promise.all([getFacturas(consulta()), getConfigFacturacion()])
	);
	type Factura = (typeof facturas.data)[number];

	let dialogo = $state<ConfigFacturacionDialog>();

	const venceEn = $derived(
		config.vence ? Math.ceil((config.vence.getTime() - Date.now()) / 86_400_000) : null
	);
	const firmado = (f: Factura) => (claseFactura(f.tipo) === 'credito' ? -f.total : f.total);
</script>

<Listado
	titulo="Facturas"
	datos={facturas.data}
	total={facturas.total}
	pagina={facturas.pagina}
	paginas={facturas.paginas}
	buscar="Buscar cliente, CUIT o número"
	vacio="No hay comprobantes en esta vista"
>
	{#snippet acciones()}
		{#if config.simulada}
			<span class="badge badge-soft badge-warning">Modo prueba: no se envía a ARCA</span>
		{:else if !config.conectada}
			<span class="badge badge-soft badge-warning">Sin conexión con ARCA</span>
		{:else if venceEn !== null && venceEn <= 30}
			<span class="badge badge-soft badge-warning">
				El certificado de ARCA vence {formatearFecha(config.vence)}
			</span>
		{:else if config.puntos.length}
			<span class="badge badge-soft badge-success">
				ARCA · {config.puntos.length > 1 ? 'Puntos de venta' : 'Punto de venta'}
				{config.puntos.map(({ numero }) => numero).join(', ')}
			</span>
		{/if}
		<Can modulo="finanzas" accion="edit">
			<button class="btn btn-ghost btn-sm" onclick={() => dialogo?.abrir(config)}>
				<Icono nombre="ajustes" /> Datos fiscales
			</button>
			<a class="btn btn-ghost btn-sm" href={resolve('finanzas/facturas/arca')}>
				<Icono nombre="candado" /> Conexión con ARCA
			</a>
		</Can>
		<Can modulo="facturas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('finanzas/facturas/nueva')}>
				<Icono nombre="mas_simple" /> Nueva factura
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Comprobante"
			clave="clase"
			multiple={false}
			opciones={Object.entries(ETIQUETA_CLASE).map(([valor, etiqueta]) => ({ valor, etiqueta }))}
		/>
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		{#if config.puntos.length > 1}
			<FiltroOpciones
				etiqueta="Sede"
				clave="sede"
				opciones={config.puntos.map(({ numero, sede }) => ({
					valor: String(numero),
					etiqueta: `${sede} (${numero})`
				}))}
			/>
		{/if}
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/finanzas/facturas/exportar" />
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="comprobante" porDefecto="">Comprobante</ColumnaOrden>
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		<ColumnaOrden clave="cliente" porDefecto="">Cliente</ColumnaOrden>
		<th>Pedido</th>
		<th class="hidden text-right xl:table-cell">Neto</th>
		<th class="hidden text-right xl:table-cell">IVA</th>
		<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
	{/snippet}
	{#snippet row(factura: Factura)}
		<td class="whitespace-nowrap">
			<a class="enlace-fila font-mono" href={resolve(`finanzas/facturas/${factura.id}`)}>
				{factura.codigo}
			</a>
			{#if factura.estado !== 'autorizada'}
				<EstadoBadge class="badge-xs" estado={ESTADO_FACTURA[factura.estado]} />
			{:else if factura.simulada}
				<span class="badge badge-soft badge-xs badge-warning">Simulada</span>
			{/if}
		</td>
		<td class="whitespace-nowrap text-suave">{formatearFecha(factura.fecha)}</td>
		<td>
			<p class="max-w-64 truncate">{factura.cliente}</p>
			<p class="secundario font-mono whitespace-nowrap">{factura.documento}</p>
		</td>
		<td>
			{#if factura.pedido_id && factura.pedido}
				<a
					class="font-mono text-sm whitespace-nowrap link-hover"
					href={resolve(`pedidos/${factura.pedido_id}`)}
				>
					{factura.pedido}
				</a>
			{/if}
		</td>
		<td class="numero hidden text-suave xl:table-cell">
			{formatearMoneda(
				claseFactura(factura.tipo) === 'credito' ? -factura.neto : factura.neto,
				'ARS'
			)}
		</td>
		<td class="numero hidden text-suave xl:table-cell">
			{formatearMoneda(
				claseFactura(factura.tipo) === 'credito' ? -factura.iva : factura.iva,
				'ARS'
			)}
		</td>
		<td class={['numero font-medium', factura.estado !== 'autorizada' && 'opacity-50']}>
			{formatearMoneda(firmado(factura), 'ARS')}
		</td>
	{/snippet}
	{#snippet footer()}
		<th colspan="4">
			Autorizados en esta vista
			{#if facturas.resumen.sinCae}
				<span class="ml-2 badge badge-soft badge-sm badge-warning">
					{facturas.resumen.sinCae} sin CAE
				</span>
			{/if}
		</th>
		<th class="numero hidden xl:table-cell">{formatearMoneda(facturas.resumen.neto, 'ARS')}</th>
		<th class="numero hidden xl:table-cell">{formatearMoneda(facturas.resumen.iva, 'ARS')}</th>
		<th class="numero">{formatearMoneda(facturas.resumen.total, 'ARS')}</th>
	{/snippet}
	{#snippet tarjeta(factura: Factura)}
		<a
			class="flex items-start justify-between gap-3"
			href={resolve(`finanzas/facturas/${factura.id}`)}
		>
			<div class="min-w-0">
				<p class="font-mono font-medium">{factura.codigo}</p>
				<p class="truncate text-sm">{factura.cliente}</p>
				<p class="secundario">{formatearFecha(factura.fecha)}</p>
			</div>
			<p class="font-semibold tabular-nums">{formatearMoneda(firmado(factura), 'ARS')}</p>
		</a>
	{/snippet}
</Listado>

<ConfigFacturacionDialog bind:this={dialogo} />
