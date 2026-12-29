<script lang="ts">
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		Can,
		EncabezadoDetalle,
		FormActions,
		FormFieldWrapper,
		Historial,
		Modal,
		PageLayout,
		Persona,
		Seccion
	} from '#lib/ui/index.ts';
	import type { Transicion } from '#lib/ui/EncabezadoDetalle.svelte';
	import CotizacionLineasEditor from '#lib/modulos/cotizaciones/componentes/CotizacionLineasEditor.svelte';
	import ArchivosAdjuntos from '#lib/modulos/adjuntos/componentes/ArchivosAdjuntos.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import CambiarMonedaDialog from '#lib/modulos/ventas/componentes/CambiarMonedaDialog.svelte';
	import { NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { formatearDosDecimales } from '#lib/utils/precios.ts';
	import {
		agregarNotaCotizacion,
		asignarCotizacion,
		cambiarEstadoCotizacion,
		cambiarMonedaCotizacion,
		cambiarTipoTrabajoCotizacion,
		convertirCotizacionAPedido,
		editarDatosCotizacion,
		eliminarCotizacion
	} from '#lib/modulos/cotizaciones/cotizaciones.remote.ts';
	import RecepcionPieza from '#lib/modulos/recepciones/componentes/RecepcionPieza.svelte';
	import { esFotoDeControl } from '#lib/modulos/adjuntos/tipos.ts';
	import {
		ETIQUETA_TIPO_TRABAJO,
		TIPOS_TRABAJO,
		recibePiezaDelCliente,
		type TipoTrabajo
	} from '#lib/modulos/ventas/trabajo.ts';
	import { getCotizaciones } from '#lib/modulos/cotizaciones/cotizaciones-consultas.remote.ts';
	import { CANALES_COTIZACION } from '#lib/modulos/cotizaciones/canales.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const cotizacion = $derived(data.cotizacion);
	const puede = (accion: string) => can(page.data.user, page.data.permisos, 'cotizaciones', accion);
	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'cotizaciones');
	const cliente = $derived(cotizacion.cliente);
	const notas = $derived(data.notas.map((nota) => ({ ...nota, detalle: nota.contenido })));

	let dialogoMoneda = $state<CambiarMonedaDialog>();
	let nota = $state('');
	let rechazo = $state<{ estadoId: number; motivo: string } | null>(null);
	let ocupado = $state(false);
	let editando = $state(false);
	let borrador = $state({
		canal: '',
		tipo: 'fabricacion' as TipoTrabajo,
		asignado: '',
		descripcion: '',
		observaciones: ''
	});

	function empezarEdicion() {
		borrador = {
			canal: cotizacion.canal,
			tipo: cotizacion.tipo_trabajo,
			asignado: cotizacion.asignado ? String(cotizacion.asignado.id) : '',
			descripcion: cotizacion.descripcion,
			observaciones: cotizacion.observaciones ?? ''
		};
		editando = true;
	}

	async function guardarDatos() {
		if (!borrador.descripcion.trim()) return toast.error('Escribí la consulta');
		ocupado = true;
		try {
			if (borrador.tipo !== cotizacion.tipo_trabajo) {
				await cambiarTipoTrabajoCotizacion({ id: cotizacion.id, tipo: borrador.tipo });
			}
			if (borrador.asignado && Number(borrador.asignado) !== cotizacion.asignado?.id) {
				await asignarCotizacion({
					cotizacion_id: cotizacion.id,
					empleado_id: Number(borrador.asignado)
				});
			}
			await editarDatosCotizacion({
				id: cotizacion.id,
				canal: borrador.canal,
				descripcion: borrador.descripcion,
				observaciones: borrador.observaciones.trim() || null
			});
			await refreshAll();
			editando = false;
			toast.success('Cotización actualizada');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo actualizar la cotización'));
		} finally {
			ocupado = false;
		}
	}

	async function ejecutar(accion: () => Promise<unknown>, exito: string) {
		ocupado = true;
		try {
			await accion();
			toast.success(exito);
			await refreshAll();
			return true;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo completar la acción'));
			return false;
		} finally {
			ocupado = false;
		}
	}

	const cambiarEstado = (estado_destino_id: number, comentario?: string) =>
		ejecutar(
			() =>
				cambiarEstadoCotizacion({ cotizacion_id: cotizacion.id, estado_destino_id, comentario }),
			'Estado actualizado'
		);

	function manejarTransicion({ estado_destino_id, destino_slug }: Transicion) {
		if (destino_slug === 'rechazada') rechazo = { estadoId: estado_destino_id, motivo: '' };
		else void cambiarEstado(estado_destino_id);
	}

	async function confirmarRechazo() {
		if (rechazo && (await cambiarEstado(rechazo.estadoId, rechazo.motivo.trim()))) rechazo = null;
	}

	async function generarPedido() {
		try {
			const { pedidoId } = await convertirCotizacionAPedido(cotizacion.id);
			toast.success('Pedido generado');
			goto(resolve(`pedidos/${pedidoId}`));
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo generar el pedido'));
		}
	}

	async function eliminar() {
		await eliminarCotizacion(cotizacion.id).updates(getCotizaciones);
		toast.success('Cotización eliminada');
		goto(resolve('cotizaciones'));
	}
</script>

<PageLayout>
	<EncabezadoDetalle
		destacarAvance={!(
			cotizacion.estado.slug === 'aprobada' &&
			!cotizacion.pedido_id &&
			can(page.data.user, page.data.permisos, 'pedidos', 'create')
		)}
		titulo="Cotización {cotizacion.numero_cotizacion}"
		subtitulo={cliente?.razon_social}
		volver={{ href: '/cotizaciones', etiqueta: 'Cotizaciones' }}
		estado={cotizacion.estado}
		transiciones={cotizacion.pedido_id ? [] : cotizacion.transiciones}
		{editando}
		onTransicion={manejarTransicion}
		puedeTransicionar={() => puede('edit')}
		estados={data.estados}
		actual="cotizacion"
		proceso={{
			pedido: cotizacion.navegacion.pedido_id,
			fabricacion: cotizacion.navegacion.orden_fabricacion_id
		}}
		eliminar={{
			modulo: 'cotizaciones',
			mensaje: `¿Eliminar la cotización ${cotizacion.numero_cotizacion}? Esta acción no se puede deshacer.`,
			onConfirmar: eliminar
		}}
	>
		{#snippet menu()}
			{#if veImportes}
				<li class="menu-title">PDF</li>
				{#each [['USD', 'Dólares (USD)'], ['ARS', 'Pesos (ARS)']] as [moneda, nombre] (moneda)}
					<li>
						<a
							href={resolve(`cotizaciones/${cotizacion.id}/pdf?moneda=${moneda}`)}
							target="_blank"
							rel="noreferrer"
						>
							{nombre}
						</a>
					</li>
				{/each}
			{/if}
		{/snippet}
		{#snippet acciones()}
			{#if editando}
				<FormActions
					pending={ocupado}
					submitText="Guardar cambios"
					onCancel={() => (editando = false)}
					onSubmit={guardarDatos}
				/>
			{:else}
				{#if puede('edit')}
					<button class="btn btn-sm" onclick={empezarEdicion}>Editar</button>
				{/if}
				{#if cotizacion.estado.slug === 'aprobada' && !cotizacion.pedido_id}
					<Can modulo="pedidos" accion="create">
						<button class="btn btn-primary btn-sm" onclick={generarPedido}>Generar pedido</button>
					</Can>
				{/if}
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	<Seccion>
		<dl class="datos">
			<div>
				<dt>Cliente</dt>
				<dd>
					<EditarContacto id={cliente?.id}>
						{cliente?.razon_social ?? 'Contacto no disponible'}
					</EditarContacto>
					{#if cliente?.nombre || cliente?.apellido}
						<span class="block text-sm text-suave">
							{[cliente.nombre, cliente.apellido].filter(Boolean).join(' ')}
						</span>
					{/if}
				</dd>
			</div>
			<div>
				<dt>Contacto</dt>
				<dd>
					{cliente?.telefono || '-'}
					{#if cliente?.email}
						<span class="block text-sm break-all text-suave">{cliente.email}</span>
					{/if}
				</dd>
			</div>
			<div>
				<dt>Fecha</dt>
				<dd>{formatearFecha(cotizacion.created_at)}</dd>
			</div>
			{#if veImportes}
				<div>
					<dt>Moneda</dt>
					<dd>
						{NOMBRE_MONEDA[cotizacion.moneda]} ({cotizacion.moneda})
						{#if cotizacion.tipo_cambio}
							<span class="block text-sm text-suave">
								US$ 1 = $ {formatearDosDecimales(cotizacion.tipo_cambio)}
							</span>
						{/if}
						{#if editando && !cotizacion.pedido_id}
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
			{/if}
			{#if editando}
				<FormFieldWrapper id="cotizacion-canal" label="Canal">
					<select id="cotizacion-canal" class="select w-full" bind:value={borrador.canal}>
						{#each Object.entries(CANALES_COTIZACION) as [valor, etiqueta] (valor)}
							<option value={valor}>{etiqueta}</option>
						{/each}
					</select>
				</FormFieldWrapper>
				<FormFieldWrapper id="cotizacion-tipo" label="Tipo de trabajo">
					<select id="cotizacion-tipo" class="select w-full" bind:value={borrador.tipo}>
						{#each TIPOS_TRABAJO as tipo (tipo)}
							<option value={tipo}>{ETIQUETA_TIPO_TRABAJO[tipo]}</option>
						{/each}
					</select>
				</FormFieldWrapper>
				<FormFieldWrapper id="cotizacion-asignado" label="Asignada a">
					<select id="cotizacion-asignado" class="select w-full" bind:value={borrador.asignado}>
						{#if !cotizacion.asignado}<option value="">Sin asignar</option>{/if}
						{#each data.empleados as empleado (empleado.id)}
							<option value={String(empleado.id)}>
								{empleado.nombre}
								{empleado.apellido ?? ''}
							</option>
						{/each}
					</select>
				</FormFieldWrapper>
				<FormFieldWrapper class="col-span-full" id="cotizacion-consulta" label="Consulta" required>
					<textarea
						id="cotizacion-consulta"
						class="textarea w-full"
						rows="3"
						bind:value={borrador.descripcion}></textarea>
				</FormFieldWrapper>
				<FormFieldWrapper
					class="col-span-full"
					id="cotizacion-observaciones"
					label="Observaciones internas"
				>
					<textarea
						id="cotizacion-observaciones"
						class="textarea w-full"
						rows="2"
						placeholder="Notas que no ve el cliente"
						bind:value={borrador.observaciones}></textarea>
				</FormFieldWrapper>
			{:else}
				<div>
					<dt>Canal</dt>
					<dd>{CANALES_COTIZACION[cotizacion.canal] ?? cotizacion.canal}</dd>
				</div>
				<div>
					<dt>Tipo de trabajo</dt>
					<dd>{ETIQUETA_TIPO_TRABAJO[cotizacion.tipo_trabajo]}</dd>
				</div>
				<div>
					<dt>Asignada a</dt>
					<dd>
						<Persona
							nombre={cotizacion.asignado?.nombre}
							apellido={cotizacion.asignado?.apellido}
							vacio="Sin asignar"
							enUnaLinea={false}
						/>
					</dd>
				</div>
				<div class="col-span-full">
					<dt>Consulta</dt>
					<dd class="whitespace-pre-wrap">{cotizacion.descripcion}</dd>
				</div>
				{#if cotizacion.observaciones}
					<div class="col-span-full">
						<dt>Observaciones internas</dt>
						<dd class="whitespace-pre-wrap">{cotizacion.observaciones}</dd>
					</div>
				{/if}
			{/if}
		</dl>
	</Seccion>

	{#if veImportes}
		<Can modulo="cotizaciones" accion="edit">
			{#key `${cotizacion.moneda}-${cotizacion.tipo_cambio}`}
				<CotizacionLineasEditor
					cotizacionId={cotizacion.id}
					bloqueada={!!cotizacion.pedido_id}
					moneda={cotizacion.moneda}
					tipoCambio={cotizacion.tipo_cambio}
					validezInicial={cotizacion.validez_dias ?? 15}
					precioTotalInicial={cotizacion.precio_total}
					descuentoGlobalInicial={cotizacion.descuento_global_porcentaje ?? 0}
					incluirIvaInicial={cotizacion.incluir_iva}
					condicionesPagoInicial={cotizacion.condiciones_pago}
					lineasIniciales={data.lineas.map((linea) => ({
						...linea,
						precio_unitario: linea.precio_unitario ?? 0,
						precio_lista_unitario: linea.precio_lista_unitario ?? 0,
						costo_materiales: linea.costo_materiales ?? 0
					}))}
					productos={data.productos}
					insumos={data.insumos}
					tiposInsumo={data.tiposInsumo}
					categoriasInsumo={data.categoriasInsumo}
					unidadesInsumo={data.unidadesInsumo}
				/>
			{/key}
		</Can>
	{/if}

	<div class="grid items-start gap-pagina lg:grid-cols-3">
		<div class="flex min-w-0 flex-col gap-pagina lg:col-span-2">
			<RecepcionPieza
				cotizacionId={cotizacion.id}
				pedidoId={cotizacion.pedido_id}
				dueno={{ tipo: 'cotizacion', id: cotizacion.id }}
				adjuntos={data.adjuntos}
				esperada={recibePiezaDelCliente(cotizacion.tipo_trabajo)}
			/>
			<ArchivosAdjuntos
				tipo="cotizacion"
				entidadId={cotizacion.id}
				adjuntos={data.adjuntos.filter((adjunto) => !esFotoDeControl(adjunto))}
			/>
			<Seccion titulo="Seguimiento interno">
				{#if puede('edit')}
					<div class="flex flex-col gap-2">
						<textarea
							class="textarea w-full"
							rows="2"
							maxlength="5000"
							placeholder="Novedades del cliente, acuerdos o cambios solicitados..."
							bind:value={nota}></textarea>
						<button
							class="btn self-end btn-sm"
							disabled={ocupado || !nota.trim()}
							onclick={() =>
								ejecutar(async () => {
									await agregarNotaCotizacion({ cotizacion_id: cotizacion.id, contenido: nota });
									nota = '';
								}, 'Nota agregada')}
						>
							Agregar nota
						</button>
					</div>
				{/if}
				<Historial eventos={notas} vacio="Todavía no hay notas." />
			</Seccion>
		</div>
		<Seccion titulo="Historial">
			<Historial eventos={data.historial} />
		</Seccion>
	</div>
</PageLayout>

{#if veImportes}
	<CambiarMonedaDialog
		bind:this={dialogoMoneda}
		moneda={cotizacion.moneda}
		tipoCambio={cotizacion.tipo_cambio}
		total={cotizacion.precio_total}
		onConfirmar={async (cambio) => {
			await cambiarMonedaCotizacion({ id: cotizacion.id, ...cambio });
			await refreshAll();
		}}
	/>
{/if}

<Modal
	open={rechazo !== null}
	titulo="Rechazar cotización"
	descripcion="El motivo queda registrado en el historial."
	alCerrar={() => (rechazo = null)}
	accion={{
		etiqueta: 'Rechazar cotización',
		peligro: true,
		pendiente: ocupado,
		deshabilitada: !rechazo?.motivo.trim(),
		onclick: confirmarRechazo
	}}
>
	{#if rechazo}
		<FormFieldWrapper id="motivo-rechazo" label="Motivo" required>
			<textarea
				id="motivo-rechazo"
				class="textarea"
				rows="3"
				maxlength="5000"
				bind:value={rechazo.motivo}
				placeholder="Ej.: el cliente consiguió mejor precio"></textarea>
		</FormFieldWrapper>
	{/if}
</Modal>
