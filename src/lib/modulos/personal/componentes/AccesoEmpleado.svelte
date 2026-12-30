<script lang="ts">
	import { page } from '$app/state';
	import { Seccion } from '#lib/ui/index.ts';
	import { intentar } from '#lib/ui/acciones.ts';
	import {
		getUsuariosSinEmpleado,
		vincularUsuarioEmpleado
	} from '#lib/modulos/configuracion/usuarios.remote.ts';
	import { mensajeServidor } from '#lib/utils/errores.ts';
	import { can } from '#lib/utils/permissions.ts';

	let {
		empleado
	}: {
		empleado: {
			id: number;
			activo: boolean | null;
			usuario: { id: number; username: string; activo: boolean | null } | null;
		};
	} = $props();

	const puedeVincular = $derived(
		empleado.activo !== false &&
			can(page.data.user, page.data.permisos, 'configuracion', 'edit') &&
			can(page.data.user, page.data.permisos, 'configuracion', 'view')
	);
	const libres = $derived(puedeVincular ? await getUsuariosSinEmpleado() : []);
	let guardando = $state(false);

	async function vincular(select: HTMLSelectElement) {
		const usuario_id = select.value ? Number(select.value) : null;
		const listo = await intentar(
			{
				exito: () => (usuario_id ? 'Usuario vinculado' : 'Usuario desvinculado'),
				error: (causa) => mensajeServidor(causa, 'No se pudo cambiar el usuario'),
				pendiente: (activo) => (guardando = activo)
			},
			() => vincularUsuarioEmpleado({ empleado_id: empleado.id, usuario_id })
		);
		if (!listo) select.value = String(empleado.usuario?.id ?? '');
	}
</script>

<Seccion titulo="Acceso al sistema">
	{#if puedeVincular}
		<select
			class="select w-full"
			aria-label="Usuario"
			disabled={guardando}
			value={String(empleado.usuario?.id ?? '')}
			onchange={(evento) => vincular(evento.currentTarget)}
		>
			<option value="">Sin usuario</option>
			{#if empleado.usuario}
				<option value={String(empleado.usuario.id)}>{empleado.usuario.username}</option>
			{/if}
			{#each libres as usuario (usuario.id)}
				<option value={String(usuario.id)}>{usuario.username}</option>
			{/each}
		</select>
	{:else}
		<p class="text-sm">
			{#if empleado.usuario}
				<span class="font-mono">{empleado.usuario.username}</span>
			{:else}
				<span class="text-suave">No tiene usuario.</span>
			{/if}
		</p>
	{/if}
	{#if empleado.usuario?.activo === false}
		<span class="mt-2 badge badge-ghost badge-sm">Desactivado</span>
	{/if}
</Seccion>
