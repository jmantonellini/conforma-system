<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Can, EncabezadoDetalle, FormActions, PageLayout, Seccion } from '#lib/ui/index.ts';
	import CamposContacto from '#lib/modulos/contactos/componentes/CamposContacto.svelte';
	import {
		actualizarContacto,
		eliminarContacto,
		obtenerContactos
	} from '#lib/modulos/contactos/contactos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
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
		{...form.enhance(async (instance) => {
			try {
				if (await instance.submit()) {
					toast.success('Contacto actualizado');
					editando = false;
				}
			} catch {
				toast.error('No se pudo actualizar el contacto');
			}
		})}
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
						<button type="button" class="btn btn-primary btn-sm" onclick={() => (editando = true)}>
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

	<Seccion titulo="Historial de pedidos">
		{#if data.pedidos.length}
			<div class="overflow-x-auto">
				<table class="table table-sm">
					<thead>
						<tr>
							<th>Pedido</th><th>Fecha</th><th>Estado</th>{#if veImportes}<th class="text-right">
									Total
								</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each data.pedidos as pedido (pedido.id)}
							<tr>
								<td>
									<a class="link link-primary" href={resolve(`pedidos/${pedido.id}`)}>
										{pedido.numero_pedido}
									</a>
								</td>
								<td>{pedido.fecha_pedido?.toLocaleDateString('es-AR') || '-'}</td>
								<td><span class="badge badge-sm">{pedido.estado || 'Sin estado'}</span></td>
								{#if veImportes}
									<td class="numero">{formatearMoneda(pedido.precio_total, pedido.moneda)}</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="text-sm text-suave">Todavía no hay pedidos para este contacto.</p>
		{/if}
	</Seccion>
</PageLayout>
