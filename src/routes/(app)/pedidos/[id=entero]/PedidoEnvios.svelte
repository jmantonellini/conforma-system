<script lang="ts">
	import { confirmar } from '#lib/ui/confirmar.svelte.ts';
	import {
		Can,
		EstadoBadge,
		FormErrors,
		Icono,
		Modal,
		FormFieldWrapper,
		Seccion
	} from '#lib/ui/index.ts';
	import {
		crearEnvio,
		marcarEntregado,
		getEnviosByPedido
	} from '#lib/modulos/pedidos/envios.remote.ts';
	import SelectTransportista from '#lib/modulos/pedidos/componentes/SelectTransportista.svelte';
	import {
		ETIQUETA_MODALIDAD,
		localidadCompleta,
		type DatosEntrega
	} from '#lib/modulos/ventas/trabajo.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { ESTADO_ENVIO } from '#lib/modulos/pedidos/tipos.ts';

	type LineaEnvio = {
		id: number;
		descripcion: string;
		cantidad: number;
		enviado: number;
		terminadas: number | null;
	};

	let {
		pedidoId,
		entrega,
		lineas,
		retenido = null
	}: {
		pedidoId: number;
		entrega: DatosEntrega;
		lineas: LineaEnvio[];
		retenido?: string | null;
	} = $props();

	async function registrar() {
		if (
			retenido &&
			!(await confirmar({
				titulo: 'El envío está retenido',
				mensaje: `Este pedido está marcado para no enviar (${retenido}). ¿Registrar el envío igual?`,
				accion: 'Registrar igual'
			}))
		)
			return;
		showModal = true;
	}

	const porEnviar = $derived(
		lineas.map((linea) => {
			const pendiente = Math.max(linea.cantidad - linea.enviado, 0);
			const listas =
				linea.terminadas === null ? pendiente : Math.max(linea.terminadas - linea.enviado, 0);
			return { ...linea, pendiente, sugerida: Math.min(pendiente, listas) };
		})
	);
	const quedanPendientes = $derived(porEnviar.some((linea) => linea.pendiente > 0));

	let envios = $derived(await getEnviosByPedido(pedidoId));

	let showModal = $state(false);
	const form = $derived(crearEnvio.for(String(pedidoId)));

	function cerrar() {
		showModal = false;
		form.element?.reset();
	}
</script>

<Seccion titulo="Envíos">
	{#snippet acciones()}
		<Can modulo="envios" accion="edit">
			{#if quedanPendientes || !porEnviar.length}
				<button class="btn btn-sm" onclick={registrar}>+ Registrar</button>
			{/if}
		</Can>
	{/snippet}
	{#if envios.length}
		<ul class="list -mx-4 sm:-mx-5">
			{#each envios as envio (envio.id)}
				{@const entregado = envio.estado === ESTADO_ENVIO.ENTREGADO}
				<li class="list-row items-center">
					<div class="list-col-grow min-w-0">
						<p class="truncate font-medium">{envio.transportista}</p>
						<p class="text-xs text-suave">
							Guía {envio.numero_guia || '-'} · {envio.cantidad_bultos} bultos
						</p>
						{#if envio.contenido.length}
							<p class="text-xs">
								{envio.contenido.map((item) => `${item.cantidad} × ${item.descripcion}`).join(', ')}
							</p>
						{/if}
						{#if envio.observaciones}
							<p class="text-xs text-suave">{envio.observaciones}</p>
						{/if}
					</div>
					<div class="list-col-wrap flex items-center gap-2">
						<EstadoBadge
							class="badge-sm capitalize"
							estado={{ nombre: envio.estado, color: entregado ? 'success' : 'warning' }}
						/>
						{#if !entregado}
							<Can modulo="envios" accion="edit">
								<button
									class="btn btn-xs"
									onclick={async () => {
										await marcarEntregado(String(envio.id));
										toast.success('Envío marcado como entregado');
									}}
								>
									Entregado
								</button>
							</Can>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-suave">Sin envíos registrados</p>
	{/if}
</Seccion>

<Modal
	bind:open={showModal}
	titulo="Registrar envío"
	alCerrar={cerrar}
	accion={{ etiqueta: 'Registrar envío', form: 'envio-form', pendiente: !!form.pending }}
>
	<form
		{...form.enhance(async (f) => {
			try {
				if (await f.submit()) {
					toast.success('Envío registrado');
					cerrar();
				}
			} catch (e) {
				toast.error(mensajeError(e, 'No se pudo registrar el envío'));
			}
		})}
		id="envio-form"
	>
		<input {...form.fields.pedido_id.as('hidden', String(pedidoId))} />
		{#if entrega.consumidor_final}
			<div role="alert" class="mb-3 alert flex items-start alert-soft py-2 text-sm alert-info">
				<Icono nombre="camion" class="size-4" />
				<span><strong>Declarar el envío como consumidor final.</strong></span>
			</div>
		{/if}
		{#if entrega.indicaciones || entrega.localidad || entrega.direccion}
			<dl class="mb-3 flex flex-col gap-1 rounded-box bg-base-200 p-3 text-sm">
				{#if entrega.localidad || entrega.direccion}
					<div>
						<dt class="secundario inline">Destino:</dt>
						<dd class="inline">
							{[
								entrega.modalidad && ETIQUETA_MODALIDAD[entrega.modalidad],
								entrega.direccion,
								localidadCompleta(entrega)
							]
								.filter(Boolean)
								.join(' · ')}
						</dd>
					</div>
				{/if}
				{#if entrega.recibe || entrega.telefono}
					<div>
						<dt class="secundario inline">Recibe:</dt>
						<dd class="inline">{[entrega.recibe, entrega.telefono].filter(Boolean).join(' · ')}</dd>
					</div>
				{/if}
				{#if entrega.indicaciones}
					<div>
						<dt class="secundario inline">Indicaciones:</dt>
						<dd class="inline whitespace-pre-line">{entrega.indicaciones}</dd>
					</div>
				{/if}
			</dl>
		{/if}
		{#if porEnviar.length}
			<div class="mb-4">
				<p class="mb-1 text-sm font-medium text-fuerte">Qué va en este envío</p>
				<table class="table table-sm">
					<thead>
						<tr>
							<th>Producto</th>
							<th class="numero">Enviados</th>
							<th class="numero w-28">Enviar ahora</th>
						</tr>
					</thead>
					<tbody>
						{#each porEnviar as linea, indice (linea.id)}
							<tr>
								<td>
									<p>{linea.descripcion}</p>
									{#if linea.terminadas !== null && linea.pendiente}
										<p class="text-xs text-suave">
											{linea.terminadas} de {linea.cantidad} terminados
										</p>
									{/if}
								</td>
								<td class="numero whitespace-nowrap">{linea.enviado} de {linea.cantidad}</td>
								<td class="numero">
									<input
										{...form.fields.lineas[indice].linea_pedido_id.as('hidden', String(linea.id))}
									/>
									{#if linea.pendiente}
										<input
											class="input w-24 text-right input-sm"
											min="0"
											max={linea.pendiente}
											aria-label="Cantidad de {linea.descripcion}"
											{...form.fields.lineas[indice].cantidad.as('number', linea.sugerida as never)}
										/>
									{:else}
										<span class="text-xs text-success">Completo</span>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
		{#if showModal}
			<SelectTransportista
				id="transportista"
				campo={form.fields.transportista as never}
				inicial={entrega.transportista ?? ''}
				requerido
			/>
		{/if}
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper label="N° de guía" id="numero_guia">
				<input class="input" {...form.fields.numero_guia.as('text')} />
			</FormFieldWrapper>
			<FormFieldWrapper label="Bultos" id="cantidad_bultos">
				<input class="input" {...form.fields.cantidad_bultos.as('number')} />
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper label="Observaciones" id="observaciones">
			<textarea class="textarea" rows="2" {...form.fields.observaciones.as('text')}></textarea>
		</FormFieldWrapper>
		<FormErrors {form} />
	</form>
</Modal>
