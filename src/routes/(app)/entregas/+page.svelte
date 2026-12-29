<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Can,
		ColumnaOrden,
		EstadoBadge,
		FiltroOpciones,
		FiltroPeriodo,
		Highlight,
		Icono,
		Listado,
		deRuta,
		parametro
	} from '#lib/ui/index.ts';
	import IndicadorNotas from '#lib/modulos/entregas/componentes/IndicadorNotas.svelte';
	import AvisoSinEnviar from '#lib/modulos/entregas/componentes/AvisoSinEnviar.svelte';
	import { leerFiltrosOrdenesEntrega } from '#lib/modulos/entregas/filtros-ordenes.ts';
	import { getSupervisores } from '#lib/modulos/entregas/lugares.remote.ts';
	import { getDepositosEntrega, getOrdenesEntrega } from '#lib/modulos/entregas/ordenes.remote.ts';
	import { ESTADOS_ENTREGA, ESTADO_ENTREGA, admiteAccion } from '#lib/modulos/entregas/tipos.ts';
	import { estaVencido, formatearFecha } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';

	const busqueda = $derived(parametro('search'));
	const consulta = deRuta('/(app)/entregas', () =>
		leerFiltrosOrdenesEntrega(page.url.searchParams)
	);
	const ordenes = $derived(await getOrdenesEntrega(consulta()));
	const depositos = $derived(await getDepositosEntrega());
	const supervisores = $derived(await getSupervisores());
	type Orden = (typeof ordenes.data)[number];

	const atrasada = (orden: Orden) =>
		(admiteAccion(orden.estado, 'preparar') || admiteAccion(orden.estado, 'entregar')) &&
		estaVencido(orden.fecha_entrega);
</script>

<AvisoSinEnviar />
<Listado
	titulo="Órdenes de entrega"
	datos={ordenes.data}
	total={ordenes.total}
	pagina={ordenes.currentPage}
	paginas={ordenes.totalPages}
	buscar="Número, lugar, cliente, orden de compra o notas..."
	vacio="No hay órdenes de entrega para estos filtros"
>
	{#snippet acciones()}
		{#if ['edit', 'preparar'].some( (accion) => can(page.data.user, page.data.permisos, 'entregas', accion) )}
			<a class="btn btn-sm" href={resolve('reparto')} data-sveltekit-reload>
				<Icono nombre="camion" /> Reparto
			</a>
		{/if}
		<Can modulo="entregas" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('entregas/nueva')}>
				<Icono nombre="mas_simple" /> Nueva orden
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Estado"
			clave="estado"
			opciones={ESTADOS_ENTREGA.map((estado) => ({
				valor: estado,
				etiqueta: ESTADO_ENTREGA[estado].nombre,
				color: ESTADO_ENTREGA[estado].color
			}))}
		/>
		<FiltroPeriodo etiqueta="Fecha" clave="fecha" />
		<FiltroOpciones
			etiqueta="Notas"
			clave="notas"
			multiple={false}
			opciones={[{ valor: 'con', etiqueta: 'Con notas' }]}
		/>
		{#if depositos.length > 1}
			<FiltroOpciones
				etiqueta="Depósito"
				clave="deposito"
				opciones={depositos.map(({ id, nombre }) => ({ valor: String(id), etiqueta: nombre }))}
			/>
		{/if}
		<FiltroOpciones
			etiqueta="Supervisor"
			clave="supervisor"
			opciones={supervisores.map(({ id, nombre }) => ({ valor: String(id), etiqueta: nombre }))}
		/>
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="numero" porDefecto="">Orden</ColumnaOrden>
		<ColumnaOrden clave="fecha" porDefecto="">Fecha</ColumnaOrden>
		<ColumnaOrden clave="lugar" porDefecto="">Lugar</ColumnaOrden>
		<ColumnaOrden clave="entrega" porDefecto="">Para el</ColumnaOrden>
		<th>Depósito</th>
		<th>Supervisor</th>
		<ColumnaOrden clave="estado" porDefecto="">Estado</ColumnaOrden>
	{/snippet}
	{#snippet row(orden: Orden)}
		<td class="whitespace-nowrap">
			<a class="enlace-fila font-mono" href={resolve(`entregas/${orden.id}`)}>
				<Highlight text={orden.codigo} query={busqueda} />
			</a>
			{#if orden.notas}<div class="mt-1"><IndicadorNotas notas={orden.notas} /></div>{/if}
		</td>
		<td class="whitespace-nowrap text-suave">{formatearFecha(orden.fecha)}</td>
		<td class="max-w-72">
			<p class="truncate font-medium"><Highlight text={orden.lugar} query={busqueda} /></p>
			<p class="secundario truncate">
				<Highlight text={orden.cliente} query={busqueda} />
				· {orden.lineas}
				{orden.lineas === 1 ? 'renglón' : 'renglones'}
			</p>
		</td>
		<td class={['whitespace-nowrap', atrasada(orden) ? 'font-medium text-error' : 'text-suave']}>
			{orden.fecha_entrega ? formatearFecha(orden.fecha_entrega) : '—'}
		</td>
		<td class="text-suave">{orden.deposito}</td>
		<td class="text-suave">{orden.supervisor ?? 'Sin asignar'}</td>
		<td><EstadoBadge class="badge-sm" estado={ESTADO_ENTREGA[orden.estado]} /></td>
	{/snippet}
	{#snippet tarjeta(orden: Orden)}
		<a class="flex items-start justify-between gap-3" href={resolve(`entregas/${orden.id}`)}>
			<div class="min-w-0">
				<p class="font-mono font-medium">{orden.codigo}</p>
				<p class="truncate text-sm">{orden.lugar}</p>
				<p class="secundario truncate">{orden.cliente} · {formatearFecha(orden.fecha)}</p>
			</div>
			<div class="flex flex-col items-end gap-1">
				<EstadoBadge class="badge-sm" estado={ESTADO_ENTREGA[orden.estado]} />
				<IndicadorNotas notas={orden.notas} />
			</div>
		</a>
	{/snippet}
</Listado>
