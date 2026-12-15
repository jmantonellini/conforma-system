<script lang="ts">
	import {
		ETIQUETA_TIPO_TRABAJO,
		TIPOS_TRABAJO,
		TIPO_TRABAJO_COLOR
	} from '#lib/modulos/ventas/trabajo.ts';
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
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { SIN_ASIGNAR } from '#lib/modulos/cotizaciones/tipos.ts';
	import { MONEDAS, NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { eliminarCotizacion } from '#lib/modulos/cotizaciones/cotizaciones.remote.ts';
	import {
		getCotizaciones,
		getEstadosCotizacion
	} from '#lib/modulos/cotizaciones/cotizaciones-consultas.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { CANALES_COTIZACION } from '#lib/modulos/cotizaciones/canales.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const filtros = deRuta('/(app)/cotizaciones', () => data.filtros);
	const listado = $derived(getCotizaciones(filtros()));
	const resultado = $derived(await listado);
	const estados = $derived(await getEstadosCotizacion());
	const empleados = $derived(await getEmpleadosOpciones());
	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'cotizaciones');
	const busqueda = $derived(parametro('search'));
</script>

<Listado
	titulo="Cotizaciones"
	datos={resultado.data}
	total={resultado.total}
	pagina={resultado.currentPage}
	paginas={resultado.totalPages}
	buscar="Número, cliente, teléfono, CUIT..."
	vacio="No hay cotizaciones para estos filtros"
>
	{#snippet acciones()}
		<Can modulo="cotizaciones" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('cotizaciones/crear')}>
				<Icono nombre="mas_simple" /> Nueva cotización
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Estado"
			clave="estado"
			opciones={estados.map((estado) => ({
				valor: String(estado.id),
				etiqueta: estado.nombre,
				color: estado.color
			}))}
		/>
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Asignada a"
			clave="asignada"
			opciones={[
				{ valor: SIN_ASIGNAR, etiqueta: 'Sin asignar' },
				...empleados.map((empleado) => ({
					valor: String(empleado.id),
					etiqueta: [empleado.nombre, empleado.apellido].filter(Boolean).join(' ')
				}))
			]}
		/>
		<FiltroOpciones
			etiqueta="Canal"
			clave="canal"
			opciones={Object.entries(CANALES_COTIZACION).map(([valor, etiqueta]) => ({
				valor,
				etiqueta
			}))}
		/>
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
		<BotonExportar ruta="/cotizaciones/exportar" />
	{/snippet}
	{#snippet resumen()}
		{#if veImportes}
			{#each resultado.totales.filter((fila) => fila.importe) as fila (fila.moneda)}
				<span>
					{fila.moneda}:
					<strong class="text-base-content">{formatearMoneda(fila.importe, fila.moneda)}</strong>
				</span>
			{/each}
		{/if}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="numero" porDefecto="">Número</ColumnaOrden>
		<ColumnaOrden clave="cliente" porDefecto="">Cliente</ColumnaOrden>
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		{#if veImportes}
			<ColumnaOrden clave="total" porDefecto="" class="text-right">Total</ColumnaOrden>
		{/if}
		<ColumnaOrden clave="estado" porDefecto="">Estado</ColumnaOrden>
		<th>Asignada a</th>
		<th></th>
	{/snippet}
	{#snippet row(cot: (typeof resultado.data)[number])}
		<td>
			<a class="enlace-fila font-mono" href={resolve(`cotizaciones/${cot.id}`)}>
				<Highlight text={cot.numero_cotizacion} query={busqueda} />
			</a>
			{#if cot.tipo_trabajo !== 'fabricacion'}
				<span class={['badge badge-soft badge-xs', TIPO_TRABAJO_COLOR[cot.tipo_trabajo]]}>
					{ETIQUETA_TIPO_TRABAJO[cot.tipo_trabajo]}
				</span>
			{/if}
		</td>
		<td>
			<p class="font-medium"><Highlight text={cot.cliente_nombre || '-'} query={busqueda} /></p>
			<p class="secundario">{CANALES_COTIZACION[cot.canal] ?? cot.canal}</p>
		</td>
		<td class="text-suave">{formatearFecha(cot.created_at)}</td>
		{#if veImportes}
			<td class="numero font-medium">
				{cot.precio_total != null ? formatearMoneda(cot.precio_total, cot.moneda) : '-'}
			</td>
		{/if}
		<td>
			<EstadoBadge
				class="badge-sm"
				estado={{ nombre: cot.estado_nombre, color: cot.estado_color }}
			/>
		</td>
		<td>
			<Persona nombre={cot.asignado_nombre} apellido={cot.asignado_apellido} vacio="Sin asignar" />
		</td>
		<td class="w-0">
			<Can modulo="cotizaciones" accion="delete">
				<button
					class="btn btn-square btn-ghost text-tenue btn-sm hover:text-error"
					title="Eliminar"
					onclick={() =>
						confirmarYEjecutar({
							mensaje: `¿Eliminar la cotización ${cot.numero_cotizacion}?`,
							ejecutar: () => eliminarCotizacion(cot.id).updates(listado),
							exito: 'Cotización eliminada'
						})}
				>
					<Icono nombre="papelera" />
				</button>
			</Can>
		</td>
	{/snippet}
</Listado>
