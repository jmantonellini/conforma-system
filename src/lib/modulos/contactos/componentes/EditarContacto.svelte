<script lang="ts">
	import type { Snippet } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Icono, Modal } from '#lib/ui/index.ts';
	import CamposContacto from '#lib/modulos/contactos/componentes/CamposContacto.svelte';
	import {
		actualizarContacto,
		obtenerContactoPorId
	} from '#lib/modulos/contactos/contactos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';

	let { id, children }: { id: number | null | undefined; children: Snippet } = $props();

	const puedeEditar = $derived(
		Boolean(id) && can(page.data.user, page.data.permisos, 'contactos', 'edit')
	);
	const veImportes = $derived(tieneImportes(page.data.user, page.data.permisos, 'contactos'));
	let open = $state(false);
	let version = $state(0);
	const formId = $derived(`editar-contacto-${id}`);
	const form = $derived(actualizarContacto.for(`panel-${id}-${version}`));

	function abrir() {
		version++;
		open = true;
	}
</script>

{#if puedeEditar && id}
	<span class="inline-flex items-center gap-1">
		<a class="link link-hover" href={resolve(`contactos/${id}`)}>{@render children()}</a>
		<button
			type="button"
			class="btn btn-square btn-ghost btn-xs print:hidden"
			aria-label="Editar contacto"
			title="Editar contacto"
			onclick={abrir}
		>
			<Icono nombre="editar" />
		</button>
	</span>
	<Modal
		bind:open
		lateral
		titulo="Editar contacto"
		accion={{ etiqueta: 'Guardar cambios', form: formId, pendiente: !!form.pending }}
	>
		<svelte:boundary>
			{@const contacto = await obtenerContactoPorId(id)}
			<form
				id={formId}
				{...form.enhance(async (instance) => {
					try {
						if (await instance.submit()) {
							toast.success('Contacto actualizado');
							open = false;
							await refreshAll();
						}
					} catch {
						toast.error('No se pudo actualizar el contacto');
					}
				})}
			>
				<CamposContacto {form} {contacto} {veImportes} />
			</form>
			<a class="mt-4 inline-block link text-sm text-suave" href={resolve(`contactos/${id}`)}>
				Abrir la ficha completa
			</a>
			{#snippet pending()}
				<span class="loading loading-md loading-spinner"></span>
			{/snippet}
		</svelte:boundary>
	</Modal>
{:else}
	{@render children()}
{/if}
