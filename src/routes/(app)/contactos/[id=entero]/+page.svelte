<script lang="ts">
	import { alEnviar } from '#lib/ui/acciones.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		Can,
		EncabezadoDetalle,
		EstadoBadge,
		FormActions,
		PageLayout,
		Seccion,
		Table
	} from '#lib/ui/index.ts';
	import CamposContacto from '#lib/modulos/contactos/componentes/CamposContacto.svelte';
	import {
		actualizarContacto,
		eliminarContacto,
		obtenerContactos
	} from '#lib/modulos/contactos/contactos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const veImportes = $derived(tieneImportes(data.user, data.permisos, 'contactos'));
	let version = $state(0);
	const form = $derived(actualizarContacto.for(`${data.contacto.id}-${version}`));
	const contacto = $derived(data.contacto);
	let editando = $state(false);

	async function eliminar() {
		await eliminarContacto(contacto.id).updates(obtenerContactos);
		toast.success('Contacto eliminado');
		goto(resolve('contactos'));
	}
</script>

<PageLayout>
	<form
		{...form.enhance(
			alEnviar({
				exito: 'Contacto actualizado',
				error: () => 'No se pudo actualizar el contacto',
				despues: () => (editando = false)
			})
		)}
		class="flex flex-col gap-pagina"
	>
		<EncabezadoDetalle
			titulo={contacto.razon_social}
			subtitulo={contacto.cuit}
			volver={{ href: '/contactos', etiqueta: 'Contactos' }}
			{editando}
			eliminar={{
				modulo: 'contactos',
				mensaje: `¿Eliminar el contacto ${contacto.razon_social}?`,
				onConfirmar: eliminar
			}}
		>
			{#snippet acciones()}
				<Can modulo="contactos" accion="edit">
					{#if editando}
						<FormActions
							pending={!!form.pending}
							submitText="Guardar cambios"
							onCancel={() => {
								version++;
								editando = false;
							}}
						/>
					{:else}
						<button type="button" class="btn btn-sm" onclick={() => (editando = true)}>
							Editar
						</button>
					{/if}
				</Can>
			{/snippet}
		</EncabezadoDetalle>
		{#key version}
			<CamposContacto {form} {contacto} {editando} {veImportes} />
		{/key}
	</form>

	<Seccion sinRelleno titulo="Historial de pedidos">
		<Table data={data.pedidos} emptyMessage="Todavía no hay pedidos para este contacto.">
			{#snippet header()}
				<th>Pedido</th>
				<th>Fecha</th>
				<th>Estado</th>
				{#if veImportes}<th class="text-right">Total</th>{/if}
			{/snippet}
			{#snippet row(pedido)}
				<td>
					<a class="enlace-fila font-mono" href={resolve(`pedidos/${pedido.id}`)}>
						{pedido.numero_pedido}
					</a>
				</td>
				<td class="text-suave">{formatearFecha(pedido.fecha_pedido)}</td>
				<td>
					<EstadoBadge
						class="badge-sm"
						estado={{ nombre: pedido.estado || 'Sin estado', color: pedido.estado_color }}
					/>
				</td>
				{#if veImportes}
					<td class="numero">{formatearMoneda(pedido.precio_total, pedido.moneda)}</td>
				{/if}
			{/snippet}
		</Table>
	</Seccion>
</PageLayout>
