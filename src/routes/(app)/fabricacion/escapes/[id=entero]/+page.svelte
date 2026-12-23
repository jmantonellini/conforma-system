<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { EncabezadoDetalle, PageLayout, Seccion, deRuta } from '#lib/ui/index.ts';
	import ArchivosAdjuntos from '#lib/modulos/adjuntos/componentes/ArchivosAdjuntos.svelte';
	import { getUnidadFabricada } from '#lib/modulos/fabricacion/fabricacion-consultas.remote.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { usaAutopartes } from '#lib/modulos/productos/tipos.ts';

	const escapes = usaAutopartes(page.data.user?.modulos);
	const id = deRuta('/(app)/fabricacion/escapes/[id=entero]', ({ id }) => id);
	const unidad = $derived(await getUnidadFabricada(id()));
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={unidad.numero
			? `${escapes ? 'Escape' : 'Unidad'} N° ${unidad.numero}`
			: unidad.numero_serie}
		subtitulo={unidad.descripcion}
		volver={{
			href: '/fabricacion/escapes',
			etiqueta: escapes ? 'Escapes fabricados' : 'Unidades fabricadas'
		}}
		estado={unidad.estado ? { id: 0, ...unidad.estado } : null}
	/>

	<div class="flex min-w-0 flex-col gap-pagina">
		<Seccion>
			<dl class="datos">
				<div>
					<dt>Fecha</dt>
					<dd>{formatearFecha(unidad.fecha)}</dd>
				</div>
				<div>
					<dt>Cliente</dt>
					<dd>{unidad.cliente ?? '-'}</dd>
				</div>
				<div>
					<dt>Producto</dt>
					<dd>
						{#if unidad.producto && unidad.producto_id}
							<a class="link link-hover" href={resolve(`productos/${unidad.producto_id}`)}>
								{unidad.producto}
							</a>
						{:else}
							-
						{/if}
					</dd>
				</div>
				<div>
					<dt>Trabajo</dt>
					<dd>
						{#if unidad.orden_id}
							<a class="link font-mono link-hover" href={resolve(`fabricacion/${unidad.orden_id}`)}>
								OF-{unidad.orden_id}
							</a>
						{:else if unidad.pedido_id}
							<a class="link font-mono link-hover" href={resolve(`pedidos/${unidad.pedido_id}`)}>
								{unidad.pedido_numero}
							</a>
						{:else}
							Sin OF
						{/if}
					</dd>
				</div>
				{#if unidad.observaciones}
					<div class="sm:col-span-full">
						<dt>Observaciones</dt>
						<dd class="whitespace-pre-line">{unidad.observaciones}</dd>
					</div>
				{/if}
			</dl>
		</Seccion>

		<ArchivosAdjuntos
			tipo="unidad"
			entidadId={unidad.id}
			adjuntos={unidad.adjuntos}
			titulo="Fotos y planos"
			vacio={escapes
				? 'Este escape no tiene fotos ni planos.'
				: 'Esta unidad no tiene fotos ni planos.'}
		/>
	</div>
</PageLayout>
