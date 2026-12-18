<script lang="ts">
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import AtributosResumen from '#lib/modulos/productos/componentes/AtributosResumen.svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { page } from '$app/state';
	import {
		cambiarEstadoUnidad,
		reabrirUnidad,
		reanudarUnidad,
		numerarUnidades,
		eliminarOrdenFabricacion
	} from '#lib/modulos/fabricacion/fabricacion.remote.ts';
	import {
		getEstadosFabricacion,
		getOrdenFabricacion,
		getOrdenesFabricacion,
		getHistorialUnidades
	} from '#lib/modulos/fabricacion/fabricacion-consultas.remote.ts';
	import {
		EncabezadoDetalle,
		EstadoBadge,
		FormActions,
		FormFieldWrapper,
		Historial,
		Icono,
		Modal,
		PageLayout,
		Seccion,
		Table,
		deRuta
	} from '#lib/ui/index.ts';
	import ArchivosAdjuntos from '#lib/modulos/adjuntos/componentes/ArchivosAdjuntos.svelte';
	import RecepcionPieza from '#lib/modulos/recepciones/componentes/RecepcionPieza.svelte';
	import { esFotoDeControl } from '#lib/modulos/adjuntos/tipos.ts';
	import {
		ETIQUETA_TIPO_TRABAJO,
		TIPO_TRABAJO_COLOR,
		recibePiezaDelCliente
	} from '#lib/modulos/ventas/trabajo.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import type { MaterialSnapshot } from '#lib/modulos/ventas/tipos.ts';
	import {
		ESTADO_FABRICACION,
		ETIQUETA_PRIORIDAD,
		etiquetaUnidad
	} from '#lib/modulos/fabricacion/tipos.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import {
		getInsumos,
		getMovimientosInsumos,
		getPendientesReceta
	} from '#lib/modulos/insumos/insumos.remote.ts';
	import ConsumoLote from '#lib/modulos/insumos/componentes/ConsumoLote.svelte';
	import { can } from '#lib/utils/permissions.ts';
	import InsumosMovimientosTabla from '#lib/modulos/insumos/componentes/InsumosMovimientosTabla.svelte';
	import EditarOrden from '#lib/modulos/fabricacion/componentes/EditarOrden.svelte';

	const idRuta = deRuta('/(app)/fabricacion/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const orden = $derived(await getOrdenFabricacion(id));
	const historial = $derived(await getHistorialUnidades(id));
	const estados = $derived(await getEstadosFabricacion());

	const puedeVerMovimientos = can(page.data.user, page.data.permisos, 'insumos', 'view');
	const puedeEditarInsumos = can(page.data.user, page.data.permisos, 'insumos', 'edit');
	const puedeEditar = can(page.data.user, page.data.permisos, 'fabricacion', 'edit');
	let editando = $state(false);
	let guardandoOrden = $state(false);
	const empleados = $derived(puedeEditarInsumos ? await getEmpleadosOpciones() : []);
	const movimientos = $derived(
		puedeVerMovimientos ? await getMovimientosInsumos({ orden_id: id, limit: 100 }) : []
	);
	const pendientes = $derived(puedeVerMovimientos ? await getPendientesReceta(id) : []);
	const conPendiente = $derived(pendientes.filter((item) => item.pendiente > 0));
	let preparando = $state(false);
	const insumosCatalogo = $derived(preparando ? (await getInsumos({ limit: 100 })).data : []);
	const varios = $derived(orden.trabajos.length > 1);
	const nombreTrabajo = (trabajo: (typeof orden.trabajos)[number]) =>
		[trabajo.producto?.codigo, trabajo.producto?.nombre ?? trabajo.descripcion]
			.filter(Boolean)
			.join(' · ') || 'Trabajo personalizado';

	let ocupado = $state(false);
	let unidadAPausar = $state<{ id: number; estadoId: number } | null>(null);
	let motivoPausa = $state('');
	let unidadAReabrir = $state<{ id: number; serie: string } | null>(null);
	let motivoReapertura = $state('');

	async function ejecutar(accion: () => Promise<unknown>, exito: string) {
		if (ocupado) return;
		ocupado = true;
		try {
			await accion();
			toast.success(exito);
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo completar la acción'));
		} finally {
			ocupado = false;
		}
	}

	const cambiarEstado = (unidadId: number, estadoId: number, comentario?: string) =>
		ejecutar(
			() =>
				cambiarEstadoUnidad({
					unidad_id: String(unidadId),
					estado_destino_id: String(estadoId),
					comentario
				}),
			'Estado actualizado'
		);

	async function confirmarPausa() {
		if (!unidadAPausar) return;
		await cambiarEstado(unidadAPausar.id, unidadAPausar.estadoId, motivoPausa.trim());
		unidadAPausar = null;
		motivoPausa = '';
	}

	async function confirmarReapertura() {
		if (!unidadAReabrir) return;
		if (!motivoReapertura.trim()) return toast.error('Contá por qué se reabre');
		const unidad = unidadAReabrir;
		await ejecutar(
			() => reabrirUnidad({ unidad_id: String(unidad.id), motivo: motivoReapertura.trim() }),
			`Unidad ${unidad.serie} de nuevo en producción`
		);
		unidadAReabrir = null;
		motivoReapertura = '';
	}

	async function eliminar() {
		await eliminarOrdenFabricacion(String(orden.id)).updates(getOrdenesFabricacion);
		toast.success('Orden eliminada');
		goto(resolve('fabricacion'));
	}
</script>

{#snippet listaInsumos(titulo: string, items: MaterialSnapshot[])}
	{#if items.length}
		<div>
			<h3 class="mb-1 text-sm font-medium text-suave">{titulo}</h3>
			<ul class="list rounded-box border border-base-300">
				{#each items as insumo, indice (indice)}
					<li class="list-row py-2">
						<span class="font-mono text-xs text-suave">
							{insumo.codigo ?? '—'}
						</span>
						<span>{insumo.nombre}</span>
						<span class="numero font-medium">{insumo.cantidad} {insumo.unidad ?? ''}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/snippet}

<PageLayout>
	<EncabezadoDetalle
		titulo="OF-{orden.id}"
		subtitulo={orden.nombre_trabajo}
		volver={{ href: '/fabricacion', etiqueta: 'Fabricación' }}
		{editando}
		estado={orden.estado}
		{estados}
		actual="fabricacion"
		proceso={{ cotizacion: orden.navegacion.cotizacion_id, pedido: orden.navegacion.pedido_id }}
		eliminar={{
			modulo: 'fabricacion',
			mensaje: `¿Eliminar la orden OF-${orden.id} y sus unidades? Esta acción no se puede deshacer.`,
			onConfirmar: eliminar
		}}
	>
		{#snippet acciones()}
			{#if editando}
				<FormActions
					formulario="editar-orden"
					pending={guardandoOrden}
					submitText="Guardar cambios"
					onCancel={() => (editando = false)}
				/>
			{:else}
				{#if puedeEditar}
					<button class="btn btn-sm" onclick={() => (editando = true)}>Editar</button>
				{/if}
				<a
					class="btn btn-sm"
					href={resolve(`fabricacion/${orden.id}/pdf`)}
					target="_blank"
					rel="noreferrer"
				>
					<Icono nombre="imprimir" /> Imprimir
				</a>
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	{#if editando}
		<EditarOrden {orden} bind:guardando={guardandoOrden} onGuardado={() => (editando = false)} />
	{:else}
		<Seccion>
			<dl class="datos">
				<div>
					<dt>Progreso</dt>
					<dd class="flex items-center gap-2">
						<progress
							class="progress w-24 progress-primary"
							value={orden.cantidad_producida}
							max={orden.cantidad_total}
						></progress>
						<span class="tabular-nums">{orden.cantidad_producida}/{orden.cantidad_total}</span>
					</dd>
				</div>
				<div>
					<dt>Cliente</dt>
					<dd>
						{#if orden.es_para_stock}
							Stock interno
						{:else}
							<EditarContacto id={orden.cliente_id}>{orden.cliente_nombre ?? '-'}</EditarContacto>
						{/if}
					</dd>
				</div>
				{#if orden.tipo_trabajo && orden.tipo_trabajo !== 'fabricacion'}
					<div>
						<dt>Tipo de trabajo</dt>
						<dd>
							<span class={['badge badge-soft', TIPO_TRABAJO_COLOR[orden.tipo_trabajo]]}>
								{ETIQUETA_TIPO_TRABAJO[orden.tipo_trabajo]}
							</span>
						</dd>
					</div>
				{/if}
				<div>
					<dt>Prioridad</dt>
					<dd><EstadoBadge estado={ETIQUETA_PRIORIDAD[orden.prioridad ?? 0]} /></dd>
				</div>
				<div>
					<dt>Asignado a</dt>
					<dd>
						{orden.empleado ? `${orden.empleado.nombre} ${orden.empleado.apellido}` : 'Sin asignar'}
					</dd>
				</div>
				<div>
					<dt>Inicio</dt>
					<dd>{formatearFecha(orden.fecha_inicio ?? orden.created_at)}</dd>
				</div>
				{#if orden.fecha_fin_real}
					<div>
						<dt>Terminada</dt>
						<dd>{formatearFecha(orden.fecha_fin_real)}</dd>
					</div>
				{:else}
					<div>
						<dt>Entrega estimada</dt>
						<dd>{formatearFecha(orden.fecha_fin_estimada)}</dd>
					</div>
				{/if}
			</dl>
		</Seccion>
	{/if}

	<Seccion titulo="Unidades">
		{#snippet acciones()}
			{#if puedeEditar && orden.unidades.some((unidad) => unidad.numero === null)}
				<button
					class="btn btn-sm"
					disabled={ocupado}
					onclick={() =>
						ejecutar(
							() => numerarUnidades(String(orden.id)),
							orden.unidades.some((unidad) => unidad.numero !== null)
								? 'Unidades restantes numeradas'
								: 'Unidades numeradas'
						)}
				>
					Asignar número grabado
				</button>
			{/if}
		{/snippet}
		<Table data={orden.unidades}>
			{#snippet header()}
				<th>N° grabado</th>
				<th>N° serie</th>
				{#if varios}<th>Producto</th>{/if}
				<th>Estado</th>
				<th>Comentario</th>
				<th class="text-right">Mover a</th>
			{/snippet}
			{#snippet row(unidad: (typeof orden.unidades)[number])}
				<td class="font-semibold tabular-nums">{unidad.numero ?? '—'}</td>
				<td>
					<span class="font-mono text-sm text-suave">{unidad.numero_serie}</span>
					{#if unidad.descripcion}
						<p class="secundario">{unidad.descripcion}</p>
					{/if}
				</td>
				{#if varios}<td class="text-sm">{unidad.trabajo ?? '—'}</td>{/if}
				<td><EstadoBadge class="badge-sm" estado={unidad.estado} /></td>
				<td class="text-sm text-suave">{unidad.comentario_estado ?? ''}</td>
				<td>
					<div class="flex flex-wrap justify-end gap-1">
						{#if unidad.estado.es_final}
							{#if puedeEditar}
								<button
									class="btn btn-ghost btn-xs"
									disabled={ocupado}
									onclick={() =>
										(unidadAReabrir = { id: unidad.id, serie: etiquetaUnidad(unidad) })}
								>
									Reabrir
								</button>
							{/if}
						{:else if unidad.esta_pausada}
							<button
								class="btn btn-xs"
								disabled={ocupado}
								onclick={() =>
									ejecutar(
										() => reanudarUnidad({ unidad_id: String(unidad.id) }),
										'Unidad reanudada'
									)}
							>
								Reanudar
							</button>
						{:else}
							{#each unidad.transiciones_disponibles as destino (destino.id)}
								<button
									class={[
										'btn btn-xs',
										destino.orden > unidad.estado.orden &&
										destino.slug !== ESTADO_FABRICACION.PAUSADO
											? 'btn-soft btn-primary'
											: 'btn-ghost'
									]}
									disabled={ocupado}
									onclick={() =>
										destino.slug === ESTADO_FABRICACION.PAUSADO
											? (unidadAPausar = { id: unidad.id, estadoId: destino.id })
											: cambiarEstado(unidad.id, destino.id)}
								>
									{destino.nombre}
								</button>
							{/each}
						{/if}
					</div>
				</td>
			{/snippet}
		</Table>
	</Seccion>

	<div class="grid items-start gap-pagina lg:grid-cols-3">
		<div class="flex min-w-0 flex-col gap-pagina lg:col-span-2">
			<Seccion
				titulo="Información para fabricar"
				descripcion={varios
					? `${orden.trabajos.length} productos del pedido`
					: orden.trabajos[0]
						? nombreTrabajo(orden.trabajos[0])
						: 'Trabajo personalizado'}
			>
				{#snippet acciones()}
					{#if !varios && orden.producto}
						<a class="btn btn-sm" href={resolve(`productos/${orden.producto.id}`)}>Ver producto</a>
					{/if}
				{/snippet}
				{#if orden.observaciones}
					<div>
						<h3 class="mb-1 text-sm font-medium text-suave">Especificaciones técnicas</h3>
						<p class="rounded-box border border-base-300 p-3 text-sm whitespace-pre-line">
							{orden.observaciones}
						</p>
					</div>
				{/if}
				{#each orden.trabajos as trabajo, indice (trabajo.linea_id ?? indice)}
					<div class={['flex flex-col gap-3', varios && 'rounded-box border border-base-300 p-3']}>
						{#if varios}
							<div class="flex items-center justify-between gap-2">
								<h3 class="font-medium">
									{indice + 1}. {nombreTrabajo(trabajo)}
									<span class="font-normal text-suave">
										· {trabajo.cantidad}
										{trabajo.cantidad === 1 ? 'unidad' : 'unidades'}
									</span>
								</h3>
								{#if trabajo.producto}
									<a
										class="btn btn-ghost btn-xs"
										href={resolve(`productos/${trabajo.producto.id}`)}
									>
										Ver producto
									</a>
								{/if}
							</div>
						{/if}
						<AtributosResumen grupos={trabajo.atributos} />
						{#if trabajo.producto?.notas_fabricacion}
							<p class="rounded-box bg-base-200/60 p-3 text-sm whitespace-pre-line">
								{trabajo.producto.notas_fabricacion}
							</p>
						{/if}
						{@render listaInsumos(
							'Insumos requeridos',
							trabajo.insumos_requeridos as MaterialSnapshot[]
						)}
					</div>
				{/each}
				{@render listaInsumos(
					'Adicionales del pedido',
					orden.insumos_adicionales as MaterialSnapshot[]
				)}
			</Seccion>

			{#if puedeVerMovimientos}
				<Seccion titulo="Consumo de insumos">
					{#snippet acciones()}
						{#if puedeEditarInsumos}
							<button class="btn btn-primary btn-sm" onclick={() => (preparando = true)}>
								Preparar insumos
							</button>
						{/if}
					{/snippet}
					{#if pendientes.length}
						<div class="mb-4 flex flex-wrap items-center gap-2 text-sm">
							{#if conPendiente.length}
								<span class="badge badge-soft badge-warning">
									{conPendiente.length} de {pendientes.length} insumos de la receta pendientes
								</span>
							{:else}
								<span class="badge badge-soft badge-success">Receta completa</span>
							{/if}
						</div>
					{/if}
					<InsumosMovimientosTabla
						{movimientos}
						mostrarOrden={false}
						emptyMessage="Sin consumos registrados"
					/>
				</Seccion>
			{/if}
		</div>

		<div class="flex min-w-0 flex-col gap-pagina">
			{#if orden.pedido_id}
				<RecepcionPieza
					cotizacionId={orden.navegacion.cotizacion_id}
					pedidoId={orden.pedido_id}
					dueno={{ tipo: 'pedido', id: orden.pedido_id }}
					adjuntos={orden.adjuntos}
					esperada={recibePiezaDelCliente(orden.tipo_trabajo)}
					soloLectura
				/>
			{/if}
			<ArchivosAdjuntos
				tipo="fabricacion"
				entidadId={orden.id}
				adjuntos={orden.adjuntos.filter((adjunto) => !esFotoDeControl(adjunto))}
			/>
			<Seccion titulo="Historial">
				<Historial eventos={historial} />
			</Seccion>
		</div>
	</div>
</PageLayout>

<Modal
	open={unidadAPausar !== null}
	titulo="Pausar unidad"
	descripcion="El motivo queda registrado en el historial de la orden."
	alCerrar={() => (unidadAPausar = null)}
	accion={{
		etiqueta: 'Pausar',
		pendiente: ocupado,
		onclick: confirmarPausa
	}}
>
	<FormFieldWrapper id="motivo-pausa" label="Motivo">
		<textarea
			id="motivo-pausa"
			class="textarea"
			rows="3"
			bind:value={motivoPausa}
			placeholder="Ej.: falta de material"></textarea>
	</FormFieldWrapper>
</Modal>

<Modal
	open={unidadAReabrir !== null}
	titulo="Reabrir unidad {unidadAReabrir?.serie ?? ''}"
	descripcion="Vuelve a En producción. Si el pedido había pasado a Completado, vuelve a En producción también."
	alCerrar={() => (unidadAReabrir = null)}
	accion={{
		etiqueta: 'Reabrir',
		pendiente: ocupado,
		onclick: confirmarReapertura
	}}
>
	<FormFieldWrapper id="motivo-reapertura" label="Motivo" required>
		<textarea
			id="motivo-reapertura"
			class="textarea"
			rows="3"
			bind:value={motivoReapertura}
			placeholder="Ej.: se marcó como terminada por error"></textarea>
	</FormFieldWrapper>
</Modal>

<Modal
	bind:open={preparando}
	titulo={`Preparar insumos · OF-${orden.id}`}
	descripcion="Se registra como un solo consumo, a nombre del empleado que retira."
	ancho="lg"
>
	{#if pendientes.length}
		<p class="mb-3 text-sm text-suave">
			Cargamos lo pendiente de la receta. Ajustá cantidades, quitá lo que no se retira o agregá
			otros insumos.
		</p>
	{/if}
	<ConsumoLote
		insumos={insumosCatalogo}
		{empleados}
		ordenId={orden.id}
		filasIniciales={conPendiente.map((item) => ({
			insumo_id: item.insumo_id,
			cantidad: item.pendiente
		}))}
		onRegistrado={() => (preparando = false)}
	/>
</Modal>
