<script lang="ts">
	import { Icono, TextoConEnlaces } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFechaHora } from '#lib/utils/fechas.ts';
	import { agregarComentario, eliminarComentario, getComentarios } from '../tareas.remote';

	let { tareaId, usuarioId }: { tareaId: number; usuarioId: number | null } = $props();

	const comentarios = $derived(await getComentarios(tareaId));
	let texto = $state('');
	let enviando = $state(false);

	async function enviar(evento: SubmitEvent) {
		evento.preventDefault();
		if (!texto.trim()) return;
		enviando = true;
		try {
			await agregarComentario({ tarea_id: tareaId, texto });
			texto = '';
		} catch (e) {
			toast.error(mensajeError(e, 'No se pudo guardar el comentario'));
		} finally {
			enviando = false;
		}
	}

	const eliminar = (id: number) =>
		confirmarYEjecutar({
			mensaje: '¿Eliminar el comentario?',
			ejecutar: () => eliminarComentario(id),
			exito: 'Comentario eliminado'
		});
</script>

<section class="space-y-3 border-t border-base-300 pt-4">
	<h3 class="text-sm font-semibold text-fuerte">
		Comentarios {#if comentarios.length}<span class="text-suave">({comentarios.length})</span>{/if}
	</h3>

	{#if comentarios.length}
		<ul class="space-y-3">
			{#each comentarios as comentario (comentario.id)}
				<li class="group rounded-box bg-base-200 px-3 py-2">
					<div class="flex items-center justify-between gap-2 text-xs text-suave">
						<span class="font-medium text-fuerte">
							{comentario.empleado?.nombre
								? `${comentario.empleado.nombre} ${comentario.empleado.apellido ?? ''}`
								: (comentario.autor ?? 'Usuario eliminado')}
						</span>
						<span class="flex items-center gap-1">
							{formatearFechaHora(comentario.created_at)}
							{#if comentario.usuario_id === usuarioId}
								<button
									type="button"
									class="btn btn-square btn-ghost btn-xs"
									aria-label="Eliminar comentario"
									onclick={() => eliminar(comentario.id)}
								>
									<Icono nombre="papelera" class="size-3.5" />
								</button>
							{/if}
						</span>
					</div>
					<TextoConEnlaces texto={comentario.texto} class="mt-1 text-sm" />
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-suave">Todavía no hay comentarios.</p>
	{/if}

	<form class="space-y-2" onsubmit={enviar}>
		<textarea
			class="textarea w-full"
			rows="2"
			placeholder="Escribí un comentario..."
			aria-label="Nuevo comentario"
			bind:value={texto}
			onkeydown={(e) => {
				if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit();
			}}></textarea>
		<div class="flex justify-end">
			<button class="btn btn-primary btn-sm" disabled={enviando || !texto.trim()}>
				{#if enviando}<span class="loading loading-xs loading-spinner"></span>{/if}
				Comentar
			</button>
		</div>
	</form>
</section>
