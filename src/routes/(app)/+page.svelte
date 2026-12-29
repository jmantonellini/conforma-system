<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { EstadoBadge, Icono, PageLayout, Persona, Seccion } from '#lib/ui/index.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { avisoVencimiento, formatearFecha } from '#lib/utils/fechas.ts';
	import { getOrdenesFabricacion } from '#lib/modulos/fabricacion/fabricacion-consultas.remote.ts';
	import { ESTADO_FABRICACION, ETIQUETA_PRIORIDAD } from '#lib/modulos/fabricacion/tipos.ts';
	import { getResumenInicio } from '#lib/modulos/inicio/inicio.remote.ts';
	import { getTareas, moverTarea } from '#lib/modulos/tareas/tareas.remote.ts';
	import { EstadosTarea, prioridadTarea } from '#lib/modulos/tareas/tipos.ts';

	const usuario = $derived(page.data.user);
	const verFabricacion = can(page.data.user, page.data.permisos, 'fabricacion', 'view');

	const resumen = $derived(await getResumenInicio());
	const produccion = $derived(
		verFabricacion
			? await getOrdenesFabricacion({
					estadoSlugs: [ESTADO_FABRICACION.EN_PRODUCCION],
					limit: 50
				})
			: { ordenes: [], total: 0 }
	);
	const ordenes = $derived(produccion.ordenes);
	const sinAsignar = $derived(ordenes.filter((orden) => !orden.empleado).length);
	const tareas = $derived(await getTareas({}));
	const misTareas = $derived(
		tareas
			.filter(
				(t) =>
					t.estado !== EstadosTarea.COMPLETADA &&
					(!usuario?.empleado_id ||
						t.asignado_a === usuario.empleado_id ||
						(t.privada && t.creada_por_id === usuario.id))
			)
			.toSorted(
				(a, b) =>
					(a.fecha_entrega ? +new Date(a.fecha_entrega) : Infinity) -
					(b.fecha_entrega ? +new Date(b.fecha_entrega) : Infinity)
			)
			.slice(0, 8)
	);

	const saludo = $derived.by(() => {
		const hora = new Date().getHours();
		return hora < 12 ? 'Buen día' : hora < 20 ? 'Buenas tardes' : 'Buenas noches';
	});
	const hoy = new Date().toLocaleDateString('es-AR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	});

	async function completar(id: number) {
		await intentar(
			{ exito: 'Tarea completada', error: () => 'No se pudo completar la tarea' },
			async () => {
				await moverTarea({ id, estado: EstadosTarea.COMPLETADA });
			}
		);
	}
</script>

<PageLayout>
	<header>
		<p class="text-sm text-suave first-letter:uppercase">{hoy}</p>
		<h1 class="titulo-pagina">
			{saludo}, {usuario?.empleado?.nombre ?? usuario?.username}
		</h1>
		{#if resumen.entregasVencidas || resumen.entregasSemana}
			<a
				class="mt-1 inline-flex flex-wrap items-center gap-x-3 text-sm hover:underline"
				href={resolve('pedidos')}
			>
				{#if resumen.entregasVencidas}
					<span class="flex items-center gap-1 font-medium text-error">
						<Icono nombre="alerta" class="size-4" />
						{resumen.entregasVencidas}
						{resumen.entregasVencidas === 1 ? 'entrega vencida' : 'entregas vencidas'}
					</span>
				{/if}
				{#if resumen.entregasSemana}
					<span class="text-suave">
						{resumen.entregasSemana}
						{resumen.entregasSemana === 1 ? 'entrega' : 'entregas'} esta semana
					</span>
				{/if}
			</a>
		{/if}
	</header>

	<div class="grid items-start gap-pagina lg:grid-cols-3">
		{#if verFabricacion}
			<Seccion
				titulo="Producción en curso"
				descripcion={ordenes.length
					? `${produccion.total} ${produccion.total === 1 ? 'orden' : 'órdenes'} en producción, por prioridad${sinAsignar ? ` · ${sinAsignar} sin asignar` : ''}`
					: undefined}
				class="lg:col-span-3"
			>
				{#snippet acciones()}
					<a class="link text-sm link-primary" href={resolve('fabricacion')}>
						{produccion.total > ordenes.length ? `Ver las ${produccion.total}` : 'Ver todas'}
					</a>
				{/snippet}
				{#if ordenes.length}
					<div class="-mx-4 overflow-x-auto sm:mx-0">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>Orden</th>
									<th>Cliente</th>
									<th>Asignado a</th>
									<th>Estado</th>
									<th>Entrega</th>
								</tr>
							</thead>
							<tbody>
								{#each ordenes as orden (orden.id)}
									{@const prioridad = ETIQUETA_PRIORIDAD[orden.prioridad ?? 0]}
									{@const entrega = orden.fecha_fin_estimada ?? orden.fecha_entrega_pedido}
									{@const aviso = avisoVencimiento(entrega)}
									<tr class="hover:bg-base-200">
										<td class="max-w-72">
											<a
												class="flex items-center gap-2 font-medium hover:text-primary"
												href={resolve(`fabricacion/${orden.id}`)}
											>
												<span class="font-mono text-xs whitespace-nowrap text-tenue">
													OF-{orden.id}
												</span>
												<span class="truncate">{orden.nombre_trabajo}</span>
												{#if orden.prioridad}
													<EstadoBadge class="badge-xs" estado={prioridad} />
												{/if}
											</a>
										</td>
										<td class="max-w-56">
											{#if orden.es_para_stock}
												<span class="text-suave">Para stock</span>
											{:else}
												<p class="truncate">{orden.cliente_nombre ?? '-'}</p>
												{#if orden.pedido}
													<a
														class="secundario hover:text-primary"
														href={resolve(`pedidos/${orden.pedido.id}`)}
													>
														{orden.pedido.numero}
													</a>
												{/if}
											{/if}
										</td>
										<td class="whitespace-nowrap">
											{#if orden.empleado}
												<Persona
													nombre={orden.empleado.nombre}
													apellido={orden.empleado.apellido}
												/>
											{:else}
												<span class="text-sm font-medium text-warning">Sin asignar</span>
											{/if}
										</td>
										<td>
											<div class="flex flex-col items-start gap-1">
												<EstadoBadge class="badge-sm" estado={orden.estado} />
												<span class="flex items-center gap-2">
													<progress
														class="progress w-14 progress-primary"
														value={orden.cantidad_producida}
														max={orden.cantidad_total}
													></progress>
													<span class="text-xs text-suave tabular-nums">
														{orden.cantidad_producida}/{orden.cantidad_total}
													</span>
												</span>
											</div>
										</td>
										<td class="whitespace-nowrap">
											{entrega ? formatearFecha(entrega) : '-'}
											{#if aviso}
												<p class={['text-xs font-medium', aviso.clase]}>{aviso.texto}</p>
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{:else}
					<p class="text-sm text-suave">No hay órdenes en producción en este momento.</p>
				{/if}
			</Seccion>
		{/if}

		<Seccion
			titulo={usuario?.empleado_id ? 'Mis tareas' : 'Tareas pendientes'}
			class="lg:col-span-3"
		>
			{#snippet acciones()}
				<a class="link text-sm link-primary" href={resolve('tareas')}>Ver todas</a>
			{/snippet}
			{#if misTareas.length}
				<ul class="-my-2 grid divide-y divide-base-300 lg:grid-cols-2 lg:gap-x-8">
					{#each misTareas as tarea (tarea.id)}
						{@const aviso = avisoVencimiento(tarea.fecha_entrega)}
						{@const prioridad = prioridadTarea(tarea.prioridad)}
						<li class="flex items-start gap-3 py-2.5">
							<input
								type="checkbox"
								class="checkbox mt-0.5 checkbox-sm"
								aria-label="Completar {tarea.titulo}"
								onchange={() => completar(tarea.id)}
							/>
							<div class="min-w-0 flex-1">
								<p class="flex items-center gap-2 text-sm font-medium">
									<span class={['status', `status-${prioridad.color}`]}></span>
									<span class="truncate">{tarea.titulo}</span>
									{#if tarea.privada}
										<span class="shrink-0 text-suave" title="Tarea privada">
											<Icono nombre="candado" class="size-3.5" />
										</span>
									{/if}
								</p>
								<div class="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs">
									{#if aviso}<span class={aviso.clase}>{aviso.texto}</span>{/if}
									{#if !usuario?.empleado_id}
										<Persona
											nombre={tarea.empleado?.nombre}
											apellido={tarea.empleado?.apellido}
											vacio="Sin asignar"
										/>
									{/if}
								</div>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="flex items-center gap-2 text-sm text-suave">
					<Icono nombre="check" class="size-4 text-success" /> No tenés tareas pendientes.
				</p>
			{/if}
		</Seccion>
	</div>
</PageLayout>
