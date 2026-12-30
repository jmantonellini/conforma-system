<script lang="ts">
	import { page } from '$app/state';
	import {
		ColumnaOrden,
		FiltroOpciones,
		Highlight,
		Icono,
		Listado,
		MenuDesplegable,
		deRuta,
		parametro
	} from '#lib/ui/index.ts';
	import LugarDialog from '#lib/modulos/entregas/componentes/LugarDialog.svelte';
	import { leerFiltrosLugares } from '#lib/modulos/entregas/filtros.ts';
	import {
		eliminarLugar,
		getLugares,
		getSupervisores
	} from '#lib/modulos/entregas/lugares.remote.ts';
	import { nivelTope, porcentajeTope } from '#lib/modulos/entregas/tope.ts';
	import { enlaceMapa } from '#lib/modulos/entregas/ubicacion.ts';
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { can } from '#lib/utils/permissions.ts';

	const consulta = deRuta('/(app)/entregas/lugares', () =>
		leerFiltrosLugares(page.url.searchParams)
	);
	const lugares = $derived(await getLugares(consulta()));
	const depositos = $derived(await getDepositosOpciones());
	const supervisores = $derived(await getSupervisores());
	type Lugar = (typeof lugares.data)[number];

	const conTope = $derived(lugares.data.some((lugar) => lugar.tope));
	const COLOR_TOPE = { excedido: 'badge-soft badge-error', cerca: 'badge-soft badge-warning' };
	const busqueda = $derived(parametro('search'));
	const administra = $derived(can(page.data.user, page.data.permisos, 'entregas', 'todos'));
	const puede = (accion: string) =>
		administra && can(page.data.user, page.data.permisos, 'entregas', accion);
	const puedeEditar = $derived(puede('edit'));
	const puedeEliminar = $derived(puede('delete'));

	let dialogo = $state<LugarDialog>();
</script>

<Listado
	titulo="Lugares"
	datos={lugares.data}
	total={lugares.total}
	pagina={lugares.currentPage}
	paginas={lugares.totalPages}
	buscar="Lugar, cliente o dirección..."
	vacio="No hay lugares para estos filtros"
>
	{#snippet acciones()}
		{#if puede('create')}
			<button class="btn btn-primary btn-sm" onclick={() => dialogo?.abrir(null)}>
				<Icono nombre="mas_simple" /> Nuevo lugar
			</button>
		{/if}
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Estado"
			clave="estado"
			multiple={false}
			opciones={[
				{ valor: 'activos', etiqueta: 'Activos' },
				{ valor: 'inactivos', etiqueta: 'Inactivos' }
			]}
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
		<ColumnaOrden clave="nombre" porDefecto="nombre">Lugar</ColumnaOrden>
		<ColumnaOrden clave="cliente" porDefecto="nombre">Cliente</ColumnaOrden>
		<th class="hidden md:table-cell">Dirección</th>
		<ColumnaOrden clave="deposito" porDefecto="nombre">Depósito</ColumnaOrden>
		<th>Supervisores</th>
		{#if conTope}<th class="text-right">Tope del mes</th>{/if}
		<th>Estado</th>
		{#if puedeEditar || puedeEliminar}<th class="w-0"></th>{/if}
	{/snippet}
	{#snippet row(lugar: Lugar)}
		{@const mapa = enlaceMapa(lugar)}
		<td class="max-w-64">
			{#if puedeEditar}
				<button class="enlace-fila text-left" onclick={() => dialogo?.abrir(lugar)}>
					<Highlight text={lugar.nombre} query={busqueda} />
				</button>
			{:else}
				<span class="font-medium"><Highlight text={lugar.nombre} query={busqueda} /></span>
			{/if}
		</td>
		<td class="max-w-64 truncate"><Highlight text={lugar.cliente} query={busqueda} /></td>
		<td class="hidden max-w-64 md:table-cell">
			<p class="truncate">{lugar.direccion || '-'}</p>
			<p class="secundario">{[lugar.localidad, lugar.provincia].filter(Boolean).join(', ')}</p>
			{#if mapa}
				<a
					class="link text-xs link-primary"
					href={mapa}
					target="_blank"
					rel="external noopener noreferrer"
				>
					Ver en el mapa
				</a>
			{/if}
		</td>
		<td class="text-suave">{lugar.deposito}</td>
		<td class="text-suave">
			{lugar.responsables.map((responsable) => responsable.nombre).join(', ') || 'Sin asignar'}
		</td>
		{#if conTope}
			<td class="text-right">
				{#if lugar.tope}
					{@const nivel = nivelTope(lugar.tope.uso)}
					<span class={['badge badge-sm tabular-nums', nivel ? COLOR_TOPE[nivel] : 'badge-ghost']}>
						{porcentajeTope(lugar.tope.uso)}
					</span>
				{:else}
					<span class="text-suave">—</span>
				{/if}
			</td>
		{/if}
		<td>
			<span class={['badge badge-sm', lugar.activo ? 'badge-soft badge-success' : 'badge-ghost']}>
				{lugar.activo ? 'Activo' : 'Inactivo'}
			</span>
		</td>
		{#if puedeEditar || puedeEliminar}
			<td>
				<MenuDesplegable alFinal class="btn btn-square btn-ghost btn-sm" titulo="Acciones">
					{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
					{#if puedeEditar}
						<li><button onclick={() => dialogo?.abrir(lugar)}>Editar</button></li>
					{/if}
					{#if puedeEliminar}
						<li>
							<button
								class="text-error"
								onclick={() =>
									confirmarYEjecutar({
										mensaje: `¿Eliminar ${lugar.nombre} de ${lugar.cliente}?`,
										ejecutar: () => eliminarLugar(lugar.id).updates(getLugares),
										exito: 'Lugar eliminado'
									})}
							>
								Eliminar
							</button>
						</li>
					{/if}
				</MenuDesplegable>
			</td>
		{/if}
	{/snippet}
</Listado>

<LugarDialog bind:this={dialogo} importes={lugares.importes} />
