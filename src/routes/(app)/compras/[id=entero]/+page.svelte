<script lang="ts">
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		Can,
		EncabezadoPagina,
		EstadoBadge,
		Icono,
		MenuDesplegable,
		PageLayout,
		Seccion,
		deRuta
	} from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import {
		cambiarEstadoOrdenCompra,
		eliminarOrdenCompra,
		getOrdenCompra
	} from '#lib/modulos/compras/compras.remote.ts';
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import RecepcionDialog from '#lib/modulos/compras/componentes/RecepcionDialog.svelte';
	import { ESTADOS_EDITABLES, ESTADO_ORDEN_COMPRA } from '#lib/modulos/compras/tipos.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { NOMBRE_MONEDA } from '#lib/utils/moneda.ts';
	import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';

	const id = deRuta('/(app)/compras/[id=entero]', ({ id }) => id);
	const orden = $derived(await getOrdenCompra(id()));
	let recepcion = $state<RecepcionDialog>();

	const editable = $derived(ESTADOS_EDITABLES.includes(orden.estado));
	const recibible = $derived(['borrador', 'enviada', 'parcial'].includes(orden.estado));
	const recibido = $derived(
		redondearPrecio(
			orden.lineas.reduce((s, l) => s + l.cantidad_recibida * (l.precio_unitario ?? 0), 0)
		)
	);
	const facturado = $derived(
		redondearPrecio(
			orden.comprobantes
				.filter((c) => !c.anulado && c.moneda === orden.moneda)
				.reduce((s, c) => s + (c.tipo.startsWith('NC') ? -c.neto : c.neto), 0)
		)
	);
	const responsable = $derived(
		orden.responsable
			? [orden.responsable.nombre, orden.responsable.apellido].filter(Boolean).join(' ')
			: null
	);

	const ACCIONES = {
		enviar: {
			titulo: 'Marcar como enviada',
			mensaje: 'La orden queda registrada como enviada al proveedor.',
			exito: 'Orden enviada',
			peligro: false
		},
		cancelar: {
			titulo: 'Cancelar orden',
			mensaje: 'La orden queda cancelada y no se puede recibir mercadería. Se puede reabrir.',
			exito: 'Orden cancelada',
			peligro: true
		},
		cerrar: {
			titulo: 'Cerrar orden',
			mensaje: 'Se da por terminada aunque no haya llegado todo. Lo pendiente deja de esperarse.',
			exito: 'Orden cerrada',
			peligro: false
		},
		reabrir: {
			titulo: 'Reabrir orden',
			mensaje: 'La orden vuelve a borrador para editarla o enviarla de nuevo.',
			exito: 'Orden reabierta',
			peligro: false
		}
	} as const;

	function cambiar(accion: keyof typeof ACCIONES) {
		const { titulo, mensaje, exito, peligro } = ACCIONES[accion];
		confirmarYEjecutar({
			titulo,
			mensaje,
			accion: titulo,
			peligro,
			exito,
			ejecutar: () => cambiarEstadoOrdenCompra({ id: orden.id, accion })
		});
	}

	async function eliminar() {
		const eliminada = await confirmarYEjecutar({
			titulo: 'Eliminar orden',
			mensaje: `${orden.codigo} se borra definitivamente. Solo se puede con órdenes en borrador.`,
			ejecutar: () => eliminarOrdenCompra(orden.id),
			exito: 'Orden eliminada'
		});
		if (eliminada) goto(resolve('compras'));
	}
</script>

<PageLayout>
	<EncabezadoPagina
		titulo={orden.codigo}
		volver={{ href: '/compras', etiqueta: 'Órdenes de compra' }}
	>
		{#snippet descripcion()}
			<EstadoBadge class="badge-sm" estado={ESTADO_ORDEN_COMPRA[orden.estado]} />
			<EditarContacto id={orden.proveedor.id}>{orden.proveedor.razon_social}</EditarContacto>
			{#if orden.proveedor.cuit}· CUIT {orden.proveedor.cuit}{/if}
		{/snippet}
		{#snippet acciones()}
			<a class="btn btn-ghost btn-sm" href={resolve(`compras/${orden.id}/pdf`)} target="_blank">
				<Icono nombre="imprimir" /> PDF
			</a>
			<Can modulo="compras" accion="edit">
				{#if editable}
					<a class="btn btn-ghost btn-sm" href={resolve(`compras/${orden.id}/editar`)}>Editar</a>
				{/if}
				{#if orden.estado === 'borrador'}
					<button class="btn btn-sm" onclick={() => cambiar('enviar')}>Marcar enviada</button>
				{/if}
				{#if recibible}
					<button class="btn btn-primary btn-sm" onclick={() => recepcion?.abrir()}>
						<Icono nombre="bandeja" /> Registrar recepción
					</button>
				{/if}
			</Can>
			<MenuDesplegable class="btn btn-ghost btn-sm" titulo="Más acciones" alFinal>
				{#snippet etiqueta()}Más <Icono nombre="abajo" />{/snippet}
				{#if orden.estado !== 'cancelada'}
					<Can modulo="finanzas" accion="create">
						<li>
							<a
								href={resolve(
									`finanzas/compras/nuevo?proveedor=${orden.proveedor_id}&orden=${orden.id}`
								)}
							>
								Cargar factura del proveedor
							</a>
						</li>
					</Can>
				{/if}
				<Can modulo="compras" accion="edit">
					{#if orden.estado === 'parcial'}
						<li><button onclick={() => cambiar('cerrar')}>Cerrar con faltantes</button></li>
					{/if}
					{#if editable && !orden.lineas.some((l) => l.cantidad_recibida > 0)}
						<li>
							<button class="text-error" onclick={() => cambiar('cancelar')}>Cancelar</button>
						</li>
					{/if}
					{#if orden.estado === 'cancelada'}
						<li><button onclick={() => cambiar('reabrir')}>Reabrir</button></li>
					{/if}
				</Can>
				{#if orden.estado === 'borrador'}
					<Can modulo="compras" accion="delete">
						<li><button class="text-error" onclick={eliminar}>Eliminar</button></li>
					</Can>
				{/if}
			</MenuDesplegable>
		{/snippet}
	</EncabezadoPagina>

	<div class="grid items-start gap-pagina lg:grid-cols-[2fr_1fr]">
		<div class="flex min-w-0 flex-col gap-pagina">
			<Seccion titulo="Renglones">
				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead>
							<tr>
								<th>Descripción</th>
								<th class="text-right">Cantidad</th>
								<th class="text-right">Recibido</th>
								{#if orden.veImportes}
									<th class="text-right">Precio unit.</th>
									<th class="text-right">Importe</th>
								{/if}
							</tr>
						</thead>
						<tbody>
							{#each orden.lineas as linea (linea.id)}
								{@const completa = linea.cantidad_recibida >= linea.cantidad}
								<tr>
									<td>
										<p>{linea.descripcion}</p>
										<p class="secundario font-mono">
											{[
												linea.insumo_codigo && `Insumo ${linea.insumo_codigo}`,
												linea.codigo_proveedor && `Cód. proveedor ${linea.codigo_proveedor}`
											]
												.filter(Boolean)
												.join(' · ')}
										</p>
									</td>
									<td class="numero whitespace-nowrap">
										{linea.cantidad}
										{linea.unidad ?? ''}
										{#if linea.presentacion_id}
											<p class="secundario">
												{textoEquivalencia(linea.cantidad, linea.factor, linea.unidad_base)}
											</p>
										{/if}
									</td>
									<td
										class={[
											'numero whitespace-nowrap',
											completa
												? 'text-success'
												: linea.cantidad_recibida > 0
													? 'text-warning'
													: 'text-suave'
										]}
									>
										{linea.cantidad_recibida}
									</td>
									{#if orden.veImportes}
										<td class="numero text-suave">
											{formatearMoneda(linea.precio_unitario ?? 0, orden.moneda)}
										</td>
										<td class="numero">
											{formatearMoneda((linea.precio_unitario ?? 0) * linea.cantidad, orden.moneda)}
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
						{#if orden.veImportes}
							<tfoot>
								<tr>
									<th colspan="4" class="text-right">Total</th>
									<th class="numero">{formatearMoneda(orden.total, orden.moneda)}</th>
								</tr>
							</tfoot>
						{/if}
					</table>
				</div>
			</Seccion>

			<Seccion titulo="Recepciones">
				{#if orden.recepciones.length}
					<ul class="flex flex-col gap-bloque">
						{#each orden.recepciones as entrega (entrega.id)}
							<li class="flex flex-col gap-junto">
								<p class="text-sm font-medium">
									{formatearFecha(entrega.fecha)}
									{#if entrega.remito}<span class="font-mono text-suave">
											· remito {entrega.remito}
										</span>{/if}
									<span class="text-suave">
										· recibió {[entrega.recibio_nombre, entrega.recibio_apellido]
											.filter(Boolean)
											.join(' ') || '—'}
									</span>
								</p>
								<p class="text-sm text-suave">
									{entrega.lineas
										.map((l) =>
											`${l.cantidad} ${l.unidad ?? ''} ${l.descripcion}`.replace(/\s+/g, ' ')
										)
										.join(' · ')}
								</p>
								{#if entrega.observaciones}
									<p class="text-sm text-warning">{entrega.observaciones}</p>
								{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-suave">Todavía no llegó mercadería de esta orden.</p>
				{/if}
			</Seccion>
		</div>

		<div class="flex min-w-0 flex-col gap-pagina">
			<Seccion titulo="Datos">
				<dl class="datos">
					<div>
						<dt>Fecha</dt>
						<dd>{formatearFecha(orden.fecha)}</dd>
					</div>
					<div>
						<dt>Entrega esperada</dt>
						<dd>{orden.fecha_entrega ? formatearFecha(orden.fecha_entrega) : '—'}</dd>
					</div>
					<div>
						<dt>Generada por</dt>
						<dd>{orden.creador ?? '—'}</dd>
					</div>
					<div>
						<dt>Responsable</dt>
						<dd>{responsable ?? 'Sin asignar'}</dd>
					</div>
					<div>
						<dt>Moneda</dt>
						<dd>{NOMBRE_MONEDA[orden.moneda]}</dd>
					</div>
					{#if orden.enviada_at}
						<div>
							<dt>Enviada</dt>
							<dd>{formatearFecha(orden.enviada_at)}</dd>
						</div>
					{/if}
					{#if orden.condiciones}
						<div>
							<dt>Condiciones de pago</dt>
							<dd>{orden.condiciones}</dd>
						</div>
					{/if}
					{#if orden.lugar_entrega}
						<div>
							<dt>Lugar de entrega</dt>
							<dd>{orden.lugar_entrega}</dd>
						</div>
					{/if}
				</dl>
				{#if orden.observaciones}
					<p class="text-sm whitespace-pre-line text-suave">{orden.observaciones}</p>
				{/if}
			</Seccion>

			{#if orden.veImportes}
				<Seccion titulo="Importes">
					<dl class="datos">
						<div>
							<dt>Pedido</dt>
							<dd class="tabular-nums">{formatearMoneda(orden.total, orden.moneda)}</dd>
						</div>
						<div>
							<dt>Recibido</dt>
							<dd class="tabular-nums">{formatearMoneda(recibido, orden.moneda)}</dd>
						</div>
						{#if orden.comprobantes.length}
							<div>
								<dt>Facturado (neto)</dt>
								<dd class={['tabular-nums', facturado > orden.total * 1.01 && 'text-warning']}>
									{formatearMoneda(facturado, orden.moneda)}
								</dd>
							</div>
						{/if}
					</dl>
					{#if facturado > orden.total * 1.01}
						<p class="text-sm text-warning">El proveedor facturó más de lo pedido.</p>
					{:else if facturado > recibido * 1.01 && orden.estado !== 'recibida'}
						<p class="text-sm text-warning">Hay facturado más de lo que llegó hasta ahora.</p>
					{/if}
				</Seccion>
			{/if}

			{#if orden.comprobantes.length}
				<Seccion titulo="Facturas del proveedor">
					<ul class="flex flex-col gap-grupo">
						{#each orden.comprobantes as comprobante (comprobante.id)}
							<li class="flex items-center justify-between gap-grupo text-sm">
								<a
									class={['link font-mono link-hover', comprobante.anulado && 'line-through']}
									href={resolve(`finanzas/compras/${comprobante.id}`)}
								>
									{comprobante.codigo}
								</a>
								<span class="text-suave">{formatearFecha(comprobante.fecha)}</span>
								<span class="tabular-nums">
									{formatearMoneda(comprobante.total, comprobante.moneda)}
								</span>
							</li>
						{/each}
					</ul>
				</Seccion>
			{/if}
		</div>
	</div>
</PageLayout>

<RecepcionDialog
	bind:this={recepcion}
	ordenId={orden.id}
	lineas={orden.lineas}
	moneda={orden.moneda}
	depositoId={orden.deposito_id}
/>
