<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { tick } from 'svelte';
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
	import {
		getEstadosFabricacion,
		getOrdenesFabricacion
	} from '#lib/modulos/fabricacion/fabricacion-consultas.remote.ts';
	import { getTrabajosPendientes } from '#lib/modulos/fabricacion/pendientes.remote.ts';
	import HojaPendientes from '#lib/modulos/fabricacion/componentes/HojaPendientes.svelte';
	import OrdenarTrabajos from '#lib/modulos/fabricacion/componentes/OrdenarTrabajos.svelte';
	import {
		ETIQUETA_PRIORIDAD,
		FILTRO_DESTINO_ORDENES,
		FILTRO_ENTREGA_ORDENES,
		SIN_RESPONSABLE
	} from '#lib/modulos/fabricacion/tipos.ts';
	import { leerFiltrosFabricacion } from '#lib/modulos/fabricacion/filtros.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { ETIQUETA_TIPO_TRABAJO, TIPO_TRABAJO_COLOR } from '#lib/modulos/ventas/trabajo.ts';
	import { estaVencido, formatearFecha } from '#lib/utils/fechas.ts';

	const [estados, empleados] = await Promise.all([getEstadosFabricacion(), getEmpleadosOpciones()]);
	const busqueda = $derived(parametro('search'));
	const consulta = deRuta('/(app)/fabricacion', () =>
		leerFiltrosFabricacion(page.url.searchParams)
	);
	const ordenes = $derived(await getOrdenesFabricacion(consulta()));

	let hoja = $state<Awaited<ReturnType<typeof getTrabajosPendientes>> | null>(null);
	let preparando = $state(false);

	async function imprimir() {
		await intentar(
			{
				error: () => 'No se pudo armar la hoja de pendientes',
				pendiente: (activo) => (preparando = activo)
			},
			async () => {
				hoja = await getTrabajosPendientes();
				await tick();
				window.print();
			}
		);
	}
</script>

{#if hoja}
	<div class="hidden print:block">
		<HojaPendientes filas={hoja} />
	</div>
{/if}

<div class={['contents', hoja && 'print:hidden']}>
	<Listado
		titulo="Fabricación"
		datos={ordenes.ordenes}
		total={ordenes.total}
		pagina={ordenes.currentPage}
		paginas={ordenes.totalPages}
		buscar="Trabajo, pedido, cliente, producto..."
		vacio="No hay órdenes de fabricación para estos filtros"
	>
		{#snippet acciones()}
			<Can modulo="fabricacion" accion="edit"><OrdenarTrabajos /></Can>
			<button class="btn btn-sm" onclick={imprimir} disabled={preparando}>
				{#if preparando}
					<span class="loading loading-xs loading-spinner"></span>
				{:else}
					<Icono nombre="imprimir" />
				{/if}
				Imprimir pendientes
			</button>
			<a class="btn btn-sm" href={resolve('fabricacion/escapes')}>Escapes fabricados</a>
			<a class="btn btn-primary btn-sm" href={resolve('fabricacion/crear')}>
				<Icono nombre="mas_simple" /> Nueva orden
			</a>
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
			<FiltroOpciones
				etiqueta="Entrega"
				clave="entrega"
				multiple={false}
				opciones={FILTRO_ENTREGA_ORDENES}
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
				etiqueta="Prioridad"
				clave="prioridad"
				opciones={Object.entries(ETIQUETA_PRIORIDAD).map(([valor, prioridad]) => ({
					valor,
					etiqueta: prioridad.nombre
				}))}
			/>
			<FiltroOpciones
				etiqueta="Destino"
				clave="destino"
				multiple={false}
				opciones={FILTRO_DESTINO_ORDENES}
			/>
			<FiltroPeriodo etiqueta="Inicio" clave="fecha" />
		{/snippet}
		{#snippet herramientas()}
			<BotonExportar ruta="/fabricacion/exportar" />
		{/snippet}
		{#snippet header()}
			<ColumnaOrden clave="orden" porDefecto="">Orden</ColumnaOrden>
			<ColumnaOrden clave="trabajo" porDefecto="">Trabajo</ColumnaOrden>
			<ColumnaOrden clave="estado" porDefecto="">Estado</ColumnaOrden>
			<th>Progreso</th>
			<ColumnaOrden clave="prioridad" porDefecto="">Prioridad</ColumnaOrden>
			<ColumnaOrden clave="responsable" porDefecto="">Responsable</ColumnaOrden>
			<ColumnaOrden clave="inicio" porDefecto="">Inicio</ColumnaOrden>
			<ColumnaOrden clave="entrega" porDefecto="">Entrega</ColumnaOrden>
		{/snippet}
		{#snippet row(orden: (typeof ordenes.ordenes)[number])}
			<td>
				<a class="enlace-fila font-mono" href={resolve(`fabricacion/${orden.id}`)}>
					<Highlight text={`OF-${orden.id}`} query={busqueda} />
				</a>
			</td>
			<td>
				<p class="font-medium">
					<Highlight text={orden.nombre_trabajo} query={busqueda} />
					{#if orden.tipo_trabajo && orden.tipo_trabajo !== 'fabricacion'}
						<span class={['badge badge-soft badge-xs', TIPO_TRABAJO_COLOR[orden.tipo_trabajo]]}>
							{ETIQUETA_TIPO_TRABAJO[orden.tipo_trabajo]}
						</span>
					{/if}
				</p>
				<p class="secundario">
					{orden.es_para_stock
						? 'Stock interno'
						: [orden.pedido?.numero, orden.cliente_nombre].filter(Boolean).join(' · ')}
				</p>
			</td>
			<td>
				<EstadoBadge class="badge-sm" estado={orden.estado} />
			</td>
			<td>
				<div class="flex items-center gap-2">
					<progress
						class="progress w-20 progress-primary"
						value={orden.cantidad_producida}
						max={orden.cantidad_total}
					></progress>
					<span class="text-xs text-suave tabular-nums">
						{orden.cantidad_producida}/{orden.cantidad_total}
					</span>
				</div>
			</td>
			<td><EstadoBadge class="badge-sm" estado={ETIQUETA_PRIORIDAD[orden.prioridad ?? 0]} /></td>
			<td><Persona nombre={orden.empleado?.nombre} apellido={orden.empleado?.apellido} /></td>
			<td class="text-suave">{formatearFecha(orden.fecha_inicio ?? orden.created_at)}</td>
			<td
				class={!orden.fecha_fin_real &&
				estaVencido(orden.fecha_fin_estimada) &&
				!orden.estado?.es_final
					? 'font-medium text-error'
					: 'text-suave'}
			>
				{formatearFecha(orden.fecha_fin_real ?? orden.fecha_fin_estimada)}
			</td>
		{/snippet}
	</Listado>
</div>
