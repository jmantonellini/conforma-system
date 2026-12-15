<script lang="ts">
	import { Can, FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import {
		crearChequera,
		eliminarChequera,
		getChequeras,
		inutilizarCheque
	} from '../chequeras.remote';

	let { cuentaId }: { cuentaId: number } = $props();

	let abierto = $state(false);
	let desde = $state('');
	let hasta = $state('');
	let guardando = $state(false);
	let inutilizar = $state<Record<number, string>>({});

	const chequeras = $derived(abierto ? await getChequeras(cuentaId) : []);

	export function abrir() {
		desde = '';
		hasta = '';
		inutilizar = {};
		abierto = true;
	}

	async function agregar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			await crearChequera({ cuenta_id: cuentaId, desde, hasta });
			desde = '';
			hasta = '';
			toast.success('Chequera cargada');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo cargar la chequera'));
		} finally {
			guardando = false;
		}
	}

	async function marcar(chequeraId: number, numero: string, inutilizado: boolean) {
		try {
			await inutilizarCheque({ chequera_id: chequeraId, numero, inutilizado });
			inutilizar[chequeraId] = '';
			toast.success(inutilizado ? 'Cheque inutilizado' : 'Cheque disponible de nuevo');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo actualizar el cheque'));
		}
	}

	function eliminar(chequera: (typeof chequeras)[number]) {
		confirmarYEjecutar({
			titulo: 'Eliminar chequera',
			mensaje: `Se quita la chequera del ${chequera.desde} al ${chequera.hasta}. Los cheques ya emitidos no cambian.`,
			ejecutar: () => eliminarChequera(chequera.id),
			exito: 'Chequera eliminada'
		});
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Chequeras"
	descripcion="Al pagar con cheque propio, el sistema sugiere el próximo número libre."
	ancho="lg"
>
	<div class="flex flex-col gap-4">
		{#if chequeras.length}
			<ul class="flex flex-col gap-3">
				{#each chequeras as chequera (chequera.id)}
					<li class="flex flex-col gap-2 rounded-box border border-base-300 p-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<p class="font-medium">
								<span class="font-mono">{chequera.desde}</span> al
								<span class="font-mono">{chequera.hasta}</span>
							</p>
							<span class={['badge badge-sm', chequera.libres ? 'badge-soft badge-success' : '']}>
								{chequera.libres ? `${chequera.libres} de ${chequera.total} libres` : 'Terminada'}
							</span>
						</div>
						{#if chequera.proximo}
							<p class="text-sm text-suave">
								Próximo: <span class="font-mono">{chequera.proximo}</span>
							</p>
						{/if}
						{#if chequera.inutilizados.length}
							<div class="flex flex-wrap items-center gap-1 text-sm text-suave">
								Inutilizados:
								{#each chequera.inutilizados as numero (numero)}
									<button
										type="button"
										class="badge font-mono badge-sm"
										title="Volver a dejarlo disponible"
										onclick={() => marcar(chequera.id, String(numero), false)}
									>
										{numero} ×
									</button>
								{/each}
							</div>
						{/if}
						<Can modulo="finanzas" accion="edit">
							<div class="flex flex-wrap items-end gap-2">
								<input
									class="input w-40 font-mono input-sm"
									inputmode="numeric"
									placeholder="N° roto o perdido"
									aria-label="Número a inutilizar"
									bind:value={inutilizar[chequera.id]}
								/>
								<button
									type="button"
									class="btn btn-sm"
									disabled={!inutilizar[chequera.id]}
									onclick={() => marcar(chequera.id, inutilizar[chequera.id], true)}
								>
									Inutilizar
								</button>
								<Can modulo="finanzas" accion="delete">
									<button
										type="button"
										class="btn ms-auto btn-ghost btn-error btn-sm"
										onclick={() => eliminar(chequera)}
									>
										Eliminar
									</button>
								</Can>
							</div>
						</Can>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-suave">Todavía no hay chequeras cargadas para esta cuenta.</p>
		{/if}

		<Can modulo="finanzas" accion="create">
			<form class="flex flex-col gap-3 border-t border-base-300 pt-4" onsubmit={agregar}>
				<h3 class="font-medium">Cargar chequera</h3>
				<div class="grid gap-4 sm:grid-cols-3">
					<FormFieldWrapper label="Primer número" id="chequera-desde" required>
						<input
							id="chequera-desde"
							class="input font-mono"
							inputmode="numeric"
							required
							bind:value={desde}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper label="Último número" id="chequera-hasta" required>
						<input
							id="chequera-hasta"
							class="input font-mono"
							inputmode="numeric"
							required
							bind:value={hasta}
						/>
					</FormFieldWrapper>
					<button class="btn self-end btn-primary" disabled={guardando}>
						{#if guardando}<span class="loading loading-xs loading-spinner"></span>{/if}
						Agregar
					</button>
				</div>
			</form>
		</Can>
	</div>
</Modal>
