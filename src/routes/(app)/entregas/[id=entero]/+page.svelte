<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		EncabezadoDetalle,
		Historial,
		Icono,
		PageLayout,
		Seccion,
		deRuta
	} from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import AvisoTope from '#lib/modulos/entregas/componentes/AvisoTope.svelte';
	import EntregarDialog from '#lib/modulos/entregas/componentes/EntregarDialog.svelte';
	import PrepararDialog from '#lib/modulos/entregas/componentes/PrepararDialog.svelte';
	import {
		anularOrden,
		cargarOrden,
		eliminarOrdenEntrega,
		getOrdenEntrega,
		reabrirOrden
	} from '#lib/modulos/entregas/ordenes.remote.ts';
	import { ESTADO_ENTREGA, admiteAccion } from '#lib/modulos/entregas/tipos.ts';
	import { enlaceMapa } from '#lib/modulos/entregas/ubicacion.ts';
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { formatearFecha, formatearFechaHora } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';

	const id = deRuta('/(app)/entregas/[id=entero]', ({ id }) => id);
	const orden = $derived(await getOrdenEntrega(id()));
	let preparar = $state<PrepararDialog>();
	let entregar = $state<EntregarDialog>();

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
	const puede = (accion: string) => can(page.data.user, page.data.permisos, 'entregas', accion);
	const puedeAnular = $derived(
		admiteAccion(orden.estado, 'anular') &&
			puede('edit') &&
			(orden.estado !== 'entregada' || puede('delete'))
	);
	const direccion = $derived(
		[orden.lugar.direccion, orden.lugar.localidad, orden.lugar.provincia].filter(Boolean).join(', ')
	);
	const mapa = $derived(enlaceMapa(orden.lugar));
	const conStock = $derived(orden.lineas.some((linea) => linea.stock !== null));
	const cantidad = (valor: number | null) => (valor === null ? '—' : formato.format(valor));

	const ETIQUETAS_COMPROBANTE: Record<string, string> = {
		entrega: 'Foto',
		firma_recibe: 'Recibió',
		firma_entrega: 'Entregó'
	};

	const cargar = () =>
		confirmarYEjecutar({
			titulo: 'Cargar en el vehículo',
			mensaje: `Lo preparado se descuenta del stock de ${orden.deposito}.`,
			accion: 'Cargar',
			peligro: false,
			exito: 'Orden cargada en el vehículo',
			ejecutar: () => cargarOrden(orden.id)
		});
	const reabrir = () =>
		confirmarYEjecutar({
			titulo: 'Volver a preparación',
			mensaje: 'Se borran las cantidades preparadas y la orden se puede editar de nuevo.',
			accion: 'Volver a preparación',
			peligro: false,
			exito: 'La orden volvió a preparación',
			ejecutar: () => reabrirOrden(orden.id)
		});
	const anular = () =>
		confirmarYEjecutar({
			titulo: `Anular ${orden.codigo}`,
			mensaje: ['en_vehiculo', 'entregada'].includes(orden.estado)
				? `Los insumos vuelven al stock de ${orden.deposito}.`
				: 'La orden queda anulada y no se puede volver a usar.',
			accion: 'Anular',
			exito: 'Orden anulada',
			ejecutar: () => anularOrden({ id: orden.id })
		});
	async function eliminar() {
		const eliminada = await confirmarYEjecutar({
			titulo: 'Eliminar orden',
			mensaje: `${orden.codigo} se borra definitivamente.`,
			exito: 'Orden eliminada',
			ejecutar: () => eliminarOrdenEntrega(orden.id)
		});
		if (eliminada) goto(resolve('entregas'));
	}
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={orden.codigo}
		volver={{ href: '/entregas', etiqueta: 'Órdenes de entrega' }}
		estado={ESTADO_ENTREGA[orden.estado]}
		subtitulo={`${orden.lugar.nombre} · ${orden.cliente.razon_social}`}
	>
		{#snippet menu()}
			<li>
				<a href={resolve(`entregas/${orden.id}/pdf`)} target="_blank">
					<Icono nombre="imprimir" /> Remito
				</a>
			</li>
			{#if admiteAccion(orden.estado, 'reabrir') && puede('preparar')}
				<li><button onclick={reabrir}>Volver a preparación</button></li>
			{/if}
			{#if puedeAnular}
				<li><button class="text-error" onclick={anular}>Anular</button></li>
			{/if}
			{#if admiteAccion(orden.estado, 'eliminar') && puede('delete')}
				<li><button class="text-error" onclick={eliminar}>Eliminar</button></li>
			{/if}
		{/snippet}
		{#snippet acciones()}
			{@const cargable = admiteAccion(orden.estado, 'cargar') && puede('preparar')}
			{#if admiteAccion(orden.estado, 'editar') && puede('edit')}
				<a class="btn btn-sm" href={resolve(`entregas/${orden.id}/editar`)}>Editar</a>
			{/if}
			{#if admiteAccion(orden.estado, 'preparar') && puede('preparar')}
				<button class="btn btn-primary btn-sm" onclick={() => preparar?.abrir()}>Preparar</button>
			{/if}
			{#if admiteAccion(orden.estado, 'entregar') && (puede('edit') || puede('preparar'))}
				<button
					class={['btn btn-sm', !cargable && 'btn-primary']}
					onclick={() => entregar?.abrir()}
				>
					Entregar
				</button>
			{/if}
			{#if cargable}
				<button class="btn btn-primary btn-sm" onclick={cargar}>
					<Icono nombre="camion" /> Cargar en vehículo
				</button>
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	{#if orden.notas}
		<div role="note" class="alert alert-soft alert-warning">
			<Icono nombre="mensaje" />
			<p class="text-sm whitespace-pre-line text-base-content">{orden.notas}</p>
		</div>
	{/if}

	<AvisoTope tope={orden.tope} />

	<div class="grid items-start gap-pagina lg:grid-cols-[2fr_1fr]">
		<Seccion titulo="Insumos">
			<div class="overflow-x-auto">
				<table class="table table-sm">
					<thead>
						<tr>
							<th>Insumo</th>
							<th class="text-right">Pedido</th>
							<th class="text-right">Preparado</th>
							<th class="text-right">Entregado</th>
							{#if conStock}<th class="text-right">Stock</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each orden.lineas as linea (linea.id)}
							{@const necesita = (linea.cantidad_preparada ?? linea.cantidad) * linea.factor}
							<tr>
								<td>
									<p>{linea.nombre}</p>
									<p class="secundario">
										<span class="font-mono">{linea.codigo}</span>
										{#if linea.pedido}· en lugar de {linea.pedido}{/if}
									</p>
								</td>
								<td class="numero whitespace-nowrap">
									{cantidad(linea.cantidad)}
									{linea.unidad}
									{#if linea.factor !== 1}
										<p class="secundario">
											{textoEquivalencia(linea.cantidad, linea.factor, linea.unidad_base)}
										</p>
									{/if}
								</td>
								<td
									class={[
										'numero',
										linea.cantidad_preparada !== null &&
											linea.cantidad_preparada < linea.cantidad &&
											'text-warning'
									]}
								>
									{cantidad(linea.cantidad_preparada)}
								</td>
								<td
									class={[
										'numero',
										linea.cantidad_entregada !== null &&
											linea.cantidad_entregada < linea.cantidad &&
											'text-warning'
									]}
								>
									{cantidad(linea.cantidad_entregada)}
								</td>
								{#if conStock}
									<td
										class={[
											'numero whitespace-nowrap',
											linea.stock !== null && linea.stock < necesita ? 'text-error' : 'text-suave'
										]}
									>
										{linea.stock === null
											? '—'
											: `${formato.format(linea.stock)} ${linea.unidad_base}`}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</Seccion>

		<div class="flex min-w-0 flex-col gap-pagina">
			<Seccion titulo="Entrega">
				<dl class="datos">
					<div>
						<dt>Dirección</dt>
						<dd>
							{direccion || '—'}
							{#if mapa}
								<a
									class="block link text-sm link-primary"
									href={mapa}
									target="_blank"
									rel="external noopener noreferrer"
								>
									Ver en el mapa
								</a>
							{/if}
						</dd>
					</div>
					{#if orden.lugar.observaciones}
						<div>
							<dt>Sobre el lugar</dt>
							<dd class="whitespace-pre-line">{orden.lugar.observaciones}</dd>
						</div>
					{/if}
					<div>
						<dt>Para el</dt>
						<dd>{orden.fecha_entrega ? formatearFecha(orden.fecha_entrega) : 'Sin fecha'}</dd>
					</div>
					<div>
						<dt>Depósito</dt>
						<dd>{orden.deposito}</dd>
					</div>
					<div>
						<dt>Supervisor</dt>
						<dd>{orden.supervisor ?? 'Sin asignar'}</dd>
					</div>
					{#if orden.orden_compra_cliente}
						<div>
							<dt>Orden de compra del cliente</dt>
							<dd class="font-mono">{orden.orden_compra_cliente}</dd>
						</div>
					{/if}
					{#if orden.entregada_at}
						<div>
							<dt>Recibió</dt>
							<dd>{orden.recibio} · {formatearFechaHora(orden.entregada_at)}</dd>
						</div>
					{/if}
				</dl>
			</Seccion>
			{#if orden.comprobantes.length}
				<Seccion titulo="Comprobantes">
					<ul class="grid grid-cols-2 gap-grupo">
						{#each orden.comprobantes as comprobante (comprobante.id)}
							{@const esFoto = comprobante.categoria === 'entrega'}
							{@const archivo = resolve(`adjuntos/${comprobante.id}`)}
							<li>
								<a href={archivo} target="_blank" title={comprobante.nombre}>
									<img
										src={esFoto ? `${archivo}?miniatura` : archivo}
										alt={comprobante.nombre}
										data-theme="light"
										class={[
											'aspect-5/2 w-full rounded-box border border-base-300 bg-base-100',
											esFoto ? 'object-cover' : 'object-contain'
										]}
										loading="lazy"
									/>
								</a>
								<p class="secundario mt-1">{ETIQUETAS_COMPROBANTE[comprobante.categoria]}</p>
							</li>
						{/each}
					</ul>
				</Seccion>
			{/if}
			<Seccion titulo="Historial">
				<Historial eventos={orden.historial} />
			</Seccion>
		</div>
	</div>
</PageLayout>

<PrepararDialog bind:this={preparar} {orden} />
<EntregarDialog bind:this={entregar} {orden} />
