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
		Persona,
		parametro,
		deRuta
	} from '#lib/ui/index.ts';
	import { getOrdenesCompra } from '#lib/modulos/compras/compras.remote.ts';
	import { leerFiltrosCompras } from '#lib/modulos/compras/filtros.ts';
	import {
		ESTADOS_ABIERTOS,
		ESTADOS_ORDEN_COMPRA,
		ESTADO_ORDEN_COMPRA,
		FILTRO_ENTREGA_COMPRA,
		SIN_RESPONSABLE
	} from '#lib/modulos/compras/tipos.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { MONEDAS, NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { estaVencido, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';

	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'compras');
	const busqueda = $derived(parametro('search'));
	const empleados = $derived(await getEmpleadosOpciones());
	const consulta = deRuta('/(app)/compras', () => leerFiltrosCompras(page.url.searchParams));
	const ordenes = $derived(await getOrdenesCompra(consulta()));
	type Orden = (typeof ordenes.data)[number];

	const atrasada = (orden: Orden) =>
		ESTADOS_ABIERTOS.includes(orden.estado) && estaVencido(orden.fecha_entrega);
</script>

<Listado
	titulo="Órdenes de compra"
	datos={ordenes.data}
	total={ordenes.total}
	pagina={ordenes.currentPage}
	paginas={ordenes.totalPages}
	buscar="Número, proveedor, CUIT o artículo..."
	vacio="No hay órdenes de compra para estos filtros"
>
	{#snippet acciones()}
		<Can modulo="compras" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('compras/nueva')}>
				<Icono nombre="mas_simple" /> Nueva orden
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Estado"
			clave="estado"
			opciones={ESTADOS_ORDEN_COMPRA.map((estado) => ({
				valor: estado,
				etiqueta: ESTADO_ORDEN_COMPRA[estado].nombre,
				color: ESTADO_ORDEN_COMPRA[estado].color
			}))}
		/>
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Entrega"
			clave="entrega"
			multiple={false}
			opciones={FILTRO_ENTREGA_COMPRA}
		/>
		<FiltroOpciones
			etiqueta="Responsable"
			clave="responsable"
			opciones={[
				{ valor: SIN_RESPONSABLE, etiqueta: 'Sin asignar' },
				...empleados.map((empleado) => ({
					valor: String(empleado.id),
					etiqueta: [empleado.nombre, empleado.apellido].filter(Boolean).join(' ')
				}))
			]}
		/>
		<FiltroOpciones
			etiqueta="Moneda"
			clave="moneda"
			opciones={MONEDAS.map((moneda) => ({ valor: moneda, etiqueta: NOMBRE_MONEDA[moneda] }))}
		/>
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/compras/exportar" />
	{/snippet}
	{#snippet resumen()}
		{#if veImportes}
			{#each ordenes.totales.filter((fila) => fila.importe) as fila (fila.moneda)}
				<span>
					{fila.moneda}:
					<strong class="text-base-content">{formatearMoneda(fila.importe, fila.moneda)}</strong>
				</span>
			{/each}
		{/if}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="numero" porDefecto="">Orden</ColumnaOrden>
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		<ColumnaOrden clave="proveedor" porDefecto="">Proveedor</ColumnaOrden>
		<ColumnaOrden clave="entrega" porDefecto="">Entrega</ColumnaOrden>
		<th>Responsable</th>
		<ColumnaOrden clave="estado" porDefecto="">Estado</ColumnaOrden>
		{#if veImportes}
			<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
		{/if}
	{/snippet}
	{#snippet row(orden: Orden)}
		<td class="whitespace-nowrap">
			<a class="enlace-fila font-mono" href={resolve(`compras/${orden.id}`)}>
				<Highlight text={orden.codigo} query={busqueda} />
			</a>
			{#if orden.creada_por}
				<p class="secundario">por {orden.creada_por}</p>
			{/if}
		</td>
		<td class="whitespace-nowrap text-suave">{formatearFecha(orden.fecha)}</td>
		<td>
			<p class="max-w-64 truncate font-medium">
				<Highlight text={orden.proveedor} query={busqueda} />
			</p>
			<p class="secundario">
				{orden.lineas}
				{orden.lineas === 1 ? 'renglón' : 'renglones'}
			</p>
		</td>
		<td class={['whitespace-nowrap', atrasada(orden) ? 'font-medium text-error' : 'text-suave']}>
			{orden.fecha_entrega ? formatearFecha(orden.fecha_entrega) : '—'}
		</td>
		<td>
			<Persona
				nombre={orden.responsable_nombre}
				apellido={orden.responsable_apellido}
				vacio="Sin asignar"
			/>
		</td>
		<td><EstadoBadge class="badge-sm" estado={ESTADO_ORDEN_COMPRA[orden.estado]} /></td>
		{#if veImportes}
			<td class={['numero font-medium', orden.estado === 'cancelada' && 'line-through opacity-50']}>
				{formatearMoneda(orden.total, orden.moneda)}
			</td>
		{/if}
	{/snippet}
	{#snippet tarjeta(orden: Orden)}
		<a class="flex items-start justify-between gap-3" href={resolve(`compras/${orden.id}`)}>
			<div class="min-w-0">
				<p class="font-mono font-medium">{orden.codigo}</p>
				<p class="truncate text-sm">{orden.proveedor}</p>
				<p class="secundario">{formatearFecha(orden.fecha)}</p>
			</div>
			<div class="flex flex-col items-end gap-1">
				<EstadoBadge class="badge-sm" estado={ESTADO_ORDEN_COMPRA[orden.estado]} />
				{#if veImportes}
					<p class="font-semibold tabular-nums">{formatearMoneda(orden.total, orden.moneda)}</p>
				{/if}
			</div>
		</a>
	{/snippet}
</Listado>
