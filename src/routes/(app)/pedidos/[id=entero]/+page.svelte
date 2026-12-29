<script lang="ts">
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import SelectorCliente from '#lib/modulos/contactos/componentes/SelectorCliente.svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Can,
		EncabezadoDetalle,
		FormActions,
		FormFieldWrapper,
		Historial,
		PageLayout,
		Seccion,
		Table,
		CampoFecha,
		Modal,
		deRuta
	} from '#lib/ui/index.ts';
	import type { Transicion } from '#lib/ui/EncabezadoDetalle.svelte';
	import {
		cambiarEstadoPedido,
		cambiarMonedaPedido,
		editarDatosPedido,
		eliminarPedido,
		cambiarCliente,
		getEstadosPedido,
		getHistorialPedido,
		getPedidoById
	} from '#lib/modulos/pedidos/pedidos.remote.ts';
	import { confirmar as confirmarCambio } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { MOTIVOS_RETENCION_ENVIO, PEDIDO_SLUG } from '#lib/modulos/pedidos/tipos.ts';
	import { ESTADO_RESERVA } from '#lib/modulos/stock/tipos.ts';
	import { fechaInput, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import PedidoEnvios from './PedidoEnvios.svelte';
	import RetencionEnvio from './RetencionEnvio.svelte';
	import PedidoEntrega from './PedidoEntrega.svelte';
	import { cambiarTipoTrabajoPedido } from '#lib/modulos/pedidos/entrega.remote.ts';
	import {
		ETIQUETA_TIPO_TRABAJO,
		TIPOS_TRABAJO,
		recibePiezaDelCliente,
		type TipoTrabajo
	} from '#lib/modulos/ventas/trabajo.ts';
	import RecepcionPieza from '#lib/modulos/recepciones/componentes/RecepcionPieza.svelte';
	import { esFotoDeControl } from '#lib/modulos/adjuntos/tipos.ts';
	import PedidoPagos from './PedidoPagos.svelte';
	import PedidoFacturas from './PedidoFacturas.svelte';
	import ArchivosAdjuntos from '#lib/modulos/adjuntos/componentes/ArchivosAdjuntos.svelte';
	import CambiarMonedaDialog from '#lib/modulos/ventas/componentes/CambiarMonedaDialog.svelte';
	import { getPagosByPedido } from '#lib/modulos/pedidos/facturacion.remote.ts';
	import { NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { formatearDosDecimales } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/pedidos/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const { pedido, lineas, insumosAdicionales, adjuntos } = $derived(await getPedidoById(id));
	const ordenHistorica = $derived(
		pedido.historico ? lineas.find((linea) => linea.produccion)?.produccion : undefined
	);
	const historial = $derived(await getHistorialPedido(id));
	const estados = $derived(await getEstadosPedido());
	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'pedidos');
	const editable = $derived(
		veImportes &&
			can(page.data.user, page.data.permisos, 'pedidos', 'edit') &&
			!pedido.estado.es_final
	);
	const puedeCambiarMoneda = $derived(
		veImportes &&
			can(page.data.user, page.data.permisos, 'pedidos', 'edit') &&
			pedido.estado.slug !== PEDIDO_SLUG.CANCELADO
	);
	const fotosDespacho = $derived(adjuntos.filter((adjunto) => adjunto.categoria === 'despacho'));
	const despachable = $derived(
		pedido.estado.slug === PEDIDO_SLUG.COMPLETADO || pedido.estado.slug === PEDIDO_SLUG.ENTREGADO
	);
	let dialogoMoneda = $state<CambiarMonedaDialog>();
	const puedeEditarDatos = $derived(
		can(page.data.user, page.data.permisos, 'pedidos', 'edit') &&
			pedido.estado.slug !== PEDIDO_SLUG.CANCELADO
	);
	let editando = $state(false);
	let guardando = $state(false);
	let retencionEnvio = $state<RetencionEnvio>();
	const puedeRetener = $derived(
		puedeEditarDatos && !pedido.retencion && pedido.estado.slug !== PEDIDO_SLUG.ENTREGADO
	);
	let borrador = $state({
		cliente: '',
		tipo: 'fabricacion' as TipoTrabajo,
		factura: '',
		entrega: '',
		entregado: '',
		observaciones: ''
	});

	function empezarEdicion() {
		borrador = {
			cliente: String(pedido.cliente?.id ?? ''),
			tipo: pedido.tipo_trabajo,
			factura: pedido.factura ?? '',
			entrega: pedido.fecha_entrega_prometida ? fechaInput(pedido.fecha_entrega_prometida) : '',
			entregado: pedido.fecha_entrega_real ? fechaInput(pedido.fecha_entrega_real) : '',
			observaciones: pedido.observaciones ?? ''
		};
		editando = true;
	}

	async function guardarDatos() {
		guardando = true;
		try {
			if (borrador.cliente && Number(borrador.cliente) !== pedido.cliente?.id) {
				await cambiarCliente({ pedido_id: pedido.id, contacto_id: Number(borrador.cliente) });
			}
			if (borrador.tipo !== pedido.tipo_trabajo) {
				await cambiarTipoTrabajoPedido({ id: pedido.id, tipo: borrador.tipo });
			}
			await editarDatosPedido({
				id: pedido.id,
				factura: borrador.factura.trim() || null,
				fecha_entrega_prometida: borrador.entrega || null,
				...(borrador.entregado && { fecha_entrega_real: borrador.entregado }),
				observaciones: borrador.observaciones.trim() || null
			});
			editando = false;
			toast.success('Pedido actualizado');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo actualizar el pedido'));
		} finally {
			guardando = false;
		}
	}
	const contacto = $derived(
		[pedido.cliente?.nombre, pedido.cliente?.apellido].filter(Boolean).join(' ')
	);

	const ETIQUETA_RESERVA = {
		[ESTADO_RESERVA.CONSUMIDA]: 'Despachado desde stock',
		[ESTADO_RESERVA.LIBERADA]: 'Reserva liberada'
	} as Record<string, string>;

	let entregando = $state<{ transicion: Transicion; fecha: string } | null>(null);
	let marcandoEntrega = $state(false);

	async function confirmarEntrega() {
		if (!entregando?.fecha) return;
		marcandoEntrega = true;
		const { transicion, fecha } = entregando;
		if (await enviarCambio(transicion, fecha)) entregando = null;
		marcandoEntrega = false;
	}

	async function enviarCambio(
		{ estado_destino_id, destino_nombre }: Transicion,
		fecha_entrega?: string
	) {
		try {
			await cambiarEstadoPedido({
				pedido_id: String(pedido.id),
				estado_destino_id: String(estado_destino_id),
				fecha_entrega
			});
			toast.success(`Pedido ${destino_nombre.toLowerCase()}`);
			return true;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo cambiar el estado'));
			return false;
		}
	}

	async function moverPedido(transicion: Transicion) {
		const { destino_nombre, destino_slug } = transicion;
		if (destino_slug === PEDIDO_SLUG.ENTREGADO) {
			entregando = { transicion, fecha: fechaInput() };
			return;
		}
		const confirmar =
			destino_slug === PEDIDO_SLUG.CANCELADO || destino_slug === PEDIDO_SLUG.DEMORADO;
		if (
			confirmar &&
			!(await confirmarCambio({
				titulo: `Pasar a ${destino_nombre}`,
				mensaje: `¿Confirmás el cambio del pedido ${pedido.numero_pedido} a "${destino_nombre}"?`,
				accion: destino_nombre,
				peligro: destino_slug === PEDIDO_SLUG.CANCELADO
			}))
		)
			return;
		await enviarCambio(transicion);
	}

	async function eliminar() {
		await eliminarPedido(pedido.id);
		toast.success('Pedido eliminado');
		goto(resolve('pedidos'));
	}
</script>

{#snippet menuPedido()}
	<li><button onclick={() => retencionEnvio?.abrir()}>Retener envío</button></li>
{/snippet}

<PageLayout>
	<EncabezadoDetalle
		menu={puedeRetener ? menuPedido : undefined}
		titulo="Pedido {pedido.numero_pedido}"
		subtitulo={pedido.cliente?.razon_social}
		volver={{ href: '/pedidos', etiqueta: 'Pedidos' }}
		estado={pedido.estado}
		transiciones={pedido.transiciones}
		{editando}
		onTransicion={moverPedido}
		puedeTransicionar={() => can(page.data.user, page.data.permisos, 'pedidos', 'edit')}
		{estados}
		actual="pedido"
		proceso={{
			cotizacion: pedido.navegacion.cotizacion_id,
			fabricacion: pedido.navegacion.orden_fabricacion_id
		}}
		eliminar={{
			modulo: 'pedidos',
			mensaje: `¿Eliminar el pedido ${pedido.numero_pedido}? Esta acción no se puede deshacer.`,
			onConfirmar: eliminar
		}}
	>
		{#snippet acciones()}
			{#if editando}
				<FormActions
					pending={guardando}
					submitText="Guardar cambios"
					onCancel={() => (editando = false)}
					onSubmit={guardarDatos}
				/>
			{:else if puedeEditarDatos}
				<button class="btn btn-sm" onclick={empezarEdicion}>Editar</button>
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	<RetencionEnvio
		bind:this={retencionEnvio}
		pedidoId={pedido.id}
		retencion={pedido.retencion}
		editable={puedeEditarDatos}
	/>

	<Seccion>
		<dl class="datos">
			{#if editando}
				<SelectorCliente
					id="pedido-cliente"
					bind:value={borrador.cliente}
					actual={pedido.cliente && {
						id: pedido.cliente.id,
						nombre: pedido.cliente.razon_social
					}}
				/>
			{:else}
				<div>
					<dt>Cliente</dt>
					<dd>
						<EditarContacto id={pedido.cliente?.id}>
							{pedido.cliente?.razon_social ?? '-'}
						</EditarContacto>
					</dd>
				</div>
			{/if}
			{#if contacto}
				<div>
					<dt>Contacto</dt>
					<dd>{contacto}</dd>
				</div>
			{/if}
			<div>
				<dt>Fecha</dt>
				<dd>{formatearFecha(pedido.fecha)}</dd>
			</div>
			{#if veImportes}
				<div>
					<dt>Moneda</dt>
					<dd>
						{NOMBRE_MONEDA[pedido.moneda]} ({pedido.moneda})
						{#if pedido.tipo_cambio}
							<span class="block text-sm text-suave">
								US$ 1 = $ {formatearDosDecimales(pedido.tipo_cambio)}
							</span>
						{/if}
						{#if editando && puedeCambiarMoneda}
							<button
								type="button"
								class="btn mt-1 btn-ghost btn-xs"
								onclick={() => dialogoMoneda?.abrir()}
							>
								Cambiar moneda
							</button>
						{/if}
					</dd>
				</div>
				<div>
					<dt>Total</dt>
					<dd class="font-semibold">{formatearMoneda(pedido.total, pedido.moneda)}</dd>
				</div>
				<div>
					<dt>Anticipo</dt>
					<dd>{formatearMoneda(pedido.anticipo, pedido.moneda)}</dd>
				</div>
			{/if}
			{#if editando}
				{#if !pedido.estado.es_final}
					<FormFieldWrapper id="pedido-tipo" label="Tipo de trabajo">
						<select id="pedido-tipo" class="select w-full" bind:value={borrador.tipo}>
							{#each TIPOS_TRABAJO as tipo (tipo)}
								<option value={tipo}>{ETIQUETA_TIPO_TRABAJO[tipo]}</option>
							{/each}
						</select>
					</FormFieldWrapper>
				{/if}
				<FormFieldWrapper id="pedido-entrega" label="Entrega prometida">
					<CampoFecha id="pedido-entrega" class="w-full" bind:value={borrador.entrega} />
				</FormFieldWrapper>
				{#if pedido.fecha_entrega_real}
					<FormFieldWrapper id="pedido-entregado" label="Fecha de entrega">
						<CampoFecha
							id="pedido-entregado"
							class="w-full"
							required
							min={fechaInput(pedido.fecha)}
							max={fechaInput()}
							bind:value={borrador.entregado}
						/>
					</FormFieldWrapper>
				{/if}
				<FormFieldWrapper id="pedido-factura" label="Factura">
					<input
						id="pedido-factura"
						class="input w-full"
						maxlength="100"
						placeholder="Ej: A-0001-00001234"
						bind:value={borrador.factura}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper class="col-span-full" id="pedido-observaciones" label="Observaciones">
					<textarea
						id="pedido-observaciones"
						class="textarea w-full"
						rows="3"
						bind:value={borrador.observaciones}></textarea>
				</FormFieldWrapper>
			{:else}
				<div>
					<dt>Tipo de trabajo</dt>
					<dd>{ETIQUETA_TIPO_TRABAJO[pedido.tipo_trabajo]}</dd>
				</div>
				<div>
					<dt>Entrega prometida</dt>
					<dd class={[!pedido.fecha_entrega_prometida && 'text-suave']}>
						{pedido.fecha_entrega_prometida
							? formatearFecha(pedido.fecha_entrega_prometida)
							: 'Sin fecha'}
					</dd>
				</div>
				{#if pedido.fecha_entrega_real}
					<div>
						<dt>Entregado el</dt>
						<dd>{formatearFecha(pedido.fecha_entrega_real)}</dd>
					</div>
				{/if}
				<div>
					<dt>Factura</dt>
					<dd class={[!pedido.factura && 'text-suave']}>
						{pedido.factura ?? 'Sin factura'}
					</dd>
				</div>
				{#if pedido.observaciones}
					<div class="col-span-full">
						<dt>Observaciones</dt>
						<dd class="whitespace-pre-wrap">{pedido.observaciones}</dd>
					</div>
				{/if}
			{/if}
		</dl>
	</Seccion>

	<Seccion titulo="Productos">
		{#snippet acciones()}
			{#if editable && !editando}
				<a class="btn btn-sm" href={resolve(`pedidos/${pedido.id}/editar`)}>Editar productos</a>
			{/if}
		{/snippet}
		<Table data={lineas}>
			{#snippet header()}
				<th>Producto</th>
				<th class="numero">Cant.</th>
				{#if veImportes}
					<th class="numero">Costo</th>
					<th class="numero">Precio lista</th>
					<th class="numero">Precio neto</th>
					<th class="numero">Subtotal</th>
				{/if}
				<th>Fabricación</th>
				<th class="numero">Enviado</th>
			{/snippet}
			{#snippet row(linea: (typeof lineas)[number])}
				<td>
					<p>{linea.producto_nombre || linea.descripcion_personalizada || '-'}</p>
					{#if linea.producto_nombre && linea.descripcion_personalizada}
						<p class="text-sm text-suave">{linea.descripcion_personalizada}</p>
					{/if}
					<p class="font-mono text-xs text-suave">
						{linea.es_flete_recepcion
							? 'Cargo'
							: linea.es_personalizado
								? 'Personalizado'
								: linea.producto_codigo}
					</p>
				</td>
				<td class="numero">{linea.cantidad}</td>
				{#if veImportes}
					<td class="numero">{formatearMoneda(linea.costo_materiales, pedido.moneda)}</td>
					<td class="numero">{formatearMoneda(linea.precio_lista_unitario, pedido.moneda)}</td>
					<td class="numero">{formatearMoneda(linea.precio_unitario, pedido.moneda)}</td>
					<td class="numero font-medium">{formatearMoneda(linea.subtotal, pedido.moneda)}</td>
				{/if}
				<td>
					{#if linea.es_flete_recepcion}
						<span class="secundario">No se fabrica</span>
					{:else if linea.reserva_stock}
						<span class="badge badge-soft badge-sm badge-info">
							{ETIQUETA_RESERVA[linea.reserva_stock.estado] ??
								`Reservado · ${linea.reserva_stock.ubicacion_nombre}`}
						</span>
					{:else if linea.produccion}
						{@const p = linea.produccion}
						<a
							href={resolve(`fabricacion/${p.orden_id}`)}
							class={['badge badge-soft badge-sm', p.es_final ? 'badge-success' : 'badge-warning']}
						>
							OF-{p.orden_id} · {p.terminadas}/{p.total}
						</a>
					{:else if pedido.historico}
						{#if ordenHistorica}
							<a
								class="link text-sm link-hover"
								href={resolve(`fabricacion/${ordenHistorica.orden_id}`)}
							>
								Incluido en OF-{ordenHistorica.orden_id}
							</a>
						{:else}
							<span class="secundario">Sin OF</span>
						{/if}
					{:else}
						<Can modulo="fabricacion" accion="create">
							<a class="btn btn-xs" href={resolve(`fabricacion/crear?linea=${linea.id}`)}>
								Pasar a fabricación
							</a>
						</Can>
					{/if}
				</td>
				<td class="numero whitespace-nowrap">
					{#if linea.es_flete_recepcion}
						<span class="secundario">-</span>
					{:else if linea.enviado >= linea.cantidad}
						<span class="badge badge-soft badge-sm badge-success">Completo</span>
					{:else if linea.enviado}
						<span class="badge badge-soft badge-sm badge-warning">
							{linea.enviado} de {linea.cantidad}
						</span>
					{:else}
						<span class="secundario">0 de {linea.cantidad}</span>
					{/if}
				</td>
			{/snippet}
			{#snippet footer()}
				{#if veImportes}
					<th colspan="5" class="numero">Total</th>
					<th class="numero text-base text-base-content">
						{formatearMoneda(pedido.total, pedido.moneda)}
					</th>
					<th></th>
					<th></th>
				{/if}
			{/snippet}
		</Table>
	</Seccion>

	{#if insumosAdicionales.length}
		<Seccion titulo="Insumos adicionales">
			<Table data={insumosAdicionales}>
				{#snippet header()}
					<th>Insumo</th>
					<th class="numero">Cantidad</th>
					{#if veImportes}
						<th class="numero">Costo</th>
						<th class="numero">Precio lista</th>
						<th class="numero">Precio neto</th>
					{/if}
				{/snippet}
				{#snippet row(insumo: (typeof insumosAdicionales)[number])}
					<td>
						<p>{insumo.nombre}</p>
						<p class="font-mono text-xs text-suave">{insumo.codigo}</p>
					</td>
					<td class="numero">{insumo.cantidad} {insumo.unidad}</td>
					{#if veImportes}
						<td class="numero">{formatearMoneda(insumo.costo_unitario, pedido.moneda)}</td>
						<td class="numero">{formatearMoneda(insumo.precio_lista_unitario, pedido.moneda)}</td>
						<td class="numero">{formatearMoneda(insumo.precio_unitario, pedido.moneda)}</td>
					{/if}
				{/snippet}
			</Table>
		</Seccion>
	{/if}

	<div class="grid items-start gap-pagina lg:grid-cols-3">
		<div class="flex min-w-0 flex-col gap-pagina lg:col-span-2">
			<RecepcionPieza
				cotizacionId={pedido.navegacion.cotizacion_id}
				pedidoId={pedido.id}
				dueno={{ tipo: 'pedido', id: pedido.id }}
				{adjuntos}
				esperada={recibePiezaDelCliente(pedido.tipo_trabajo)}
			/>
			<ArchivosAdjuntos
				tipo="pedido"
				entidadId={pedido.id}
				adjuntos={adjuntos.filter((adjunto) => !esFotoDeControl(adjunto))}
			/>
			{#if fotosDespacho.length || despachable}
				<ArchivosAdjuntos
					tipo="pedido"
					entidadId={pedido.id}
					adjuntos={fotosDespacho}
					categoria="despacho"
					titulo="Fotos del despacho"
					descripcion="Cómo salió el pedido: embalaje y estado, como respaldo ante reclamos."
					vacio="Sin fotos del despacho."
				/>
			{/if}
		</div>

		<div class="flex min-w-0 flex-col gap-pagina">
			{#if veImportes}<PedidoPagos
					pedidoId={pedido.id}
					clienteId={pedido.cliente?.id ?? null}
				/>{/if}
			{#if veImportes && pedido.cliente}
				<Can modulo="finanzas">
					<PedidoFacturas pedidoId={pedido.id} />
				</Can>
			{/if}
			<PedidoEntrega
				pedidoId={pedido.id}
				entrega={pedido.entrega}
				finalizado={pedido.estado.es_final ?? false}
			/>
			<Can modulo="envios">
				<PedidoEnvios
					pedidoId={pedido.id}
					retenido={pedido.retencion ? MOTIVOS_RETENCION_ENVIO[pedido.retencion.motivo] : null}
					entrega={pedido.entrega.datos}
					lineas={lineas
						.filter((linea) => !linea.es_flete_recepcion && linea.cantidad > 0)
						.map((linea) => ({
							id: linea.id,
							descripcion: linea.producto_nombre || linea.descripcion_personalizada || 'Producto',
							cantidad: linea.cantidad,
							enviado: linea.enviado,
							terminadas: linea.produccion ? linea.produccion.terminadas : null
						}))}
				/>
			</Can>
			<Seccion titulo="Historial">
				<Historial eventos={historial} />
			</Seccion>
		</div>
	</div>
</PageLayout>

<Modal
	open={!!entregando}
	titulo="Marcar como entregado"
	descripcion="Si se entregó otro día, cambiá la fecha para que quede bien registrada."
	ancho="sm"
	alCerrar={() => (entregando = null)}
	accion={{
		etiqueta: 'Marcar entregado',
		onclick: confirmarEntrega,
		pendiente: marcandoEntrega,
		deshabilitada: !entregando?.fecha
	}}
>
	{#if entregando}
		<FormFieldWrapper id="fecha-entregado" label="Fecha de entrega" required>
			<CampoFecha
				id="fecha-entregado"
				class="w-full"
				required
				min={fechaInput(pedido.fecha)}
				max={fechaInput()}
				bind:value={entregando.fecha}
			/>
		</FormFieldWrapper>
	{/if}
</Modal>

{#if veImportes}
	<CambiarMonedaDialog
		bind:this={dialogoMoneda}
		moneda={pedido.moneda}
		tipoCambio={pedido.tipo_cambio}
		total={pedido.total}
		onConfirmar={async (cambio) => {
			await cambiarMonedaPedido({ id: pedido.id, ...cambio });
			await getPagosByPedido(pedido.id).refresh();
		}}
	/>
{/if}
