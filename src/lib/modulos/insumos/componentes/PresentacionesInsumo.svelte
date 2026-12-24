<script lang="ts">
	import { page } from '$app/state';
	import { FormFieldWrapper, Modal, Seccion } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import {
		eliminarPresentacion,
		getPresentaciones,
		guardarPresentacion
	} from '../presentaciones.remote';

	type Presentacion = Awaited<ReturnType<typeof getPresentaciones>>[number];

	let { insumoId, unidad }: { insumoId: number; unidad: string } = $props();

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 });
	const todas = $derived(await getPresentaciones());
	const presentaciones = $derived(todas.filter((p) => p.insumo_id === insumoId));
	const puedeEditar = $derived(can(page.data.user, page.data.permisos, 'insumos', 'edit'));

	let abierto = $state(false);
	let guardando = $state(false);
	let editando = $state<Presentacion | null>(null);
	let nombre = $state('');
	let factor = $state('');
	let activo = $state(true);
	const factorNumero = $derived(parsearNumeroDecimal(factor) ?? 0);

	function abrir(presentacion: Presentacion | null) {
		editando = presentacion;
		nombre = presentacion?.nombre ?? '';
		factor = presentacion ? String(presentacion.factor) : '';
		activo = presentacion?.activo ?? true;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando || !nombre.trim() || factorNumero <= 0) return;
		guardando = true;
		try {
			await guardarPresentacion({
				id: editando?.id,
				insumo_id: insumoId,
				nombre,
				factor: factorNumero,
				activo
			});
			abierto = false;
			toast.success('Presentación guardada');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar la presentación'));
		} finally {
			guardando = false;
		}
	}

	function eliminar() {
		const presentacion = editando;
		if (!presentacion) return;
		abierto = false;
		void confirmarYEjecutar({
			mensaje: `¿Eliminar la presentación ${presentacion.nombre}?`,
			ejecutar: () => eliminarPresentacion(presentacion.id),
			exito: 'Presentación eliminada'
		});
	}
</script>

{#if puedeEditar || presentaciones.length}
	<Seccion titulo="Presentaciones">
		{#snippet acciones()}
			{#if puedeEditar}
				<button class="btn btn-outline btn-sm" onclick={() => abrir(null)}>Agregar</button>
			{/if}
		{/snippet}
		{#if presentaciones.length}
			<ul class="-my-1 divide-y divide-base-300">
				{#each presentaciones as presentacion (presentacion.id)}
					<li class="flex items-center justify-between gap-3 py-2 text-sm">
						<span class="min-w-0 truncate">
							{#if puedeEditar}
								<button class="enlace-fila" onclick={() => abrir(presentacion)}>
									{presentacion.nombre}
								</button>
							{:else}
								{presentacion.nombre}
							{/if}
							{#if !presentacion.activo}<span class="secundario">· inactiva</span>{/if}
						</span>
						<span class="shrink-0 text-suave tabular-nums">
							{formato.format(presentacion.factor)}
							{unidad}
						</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-suave">
				Si lo comprás por caja, bidón o rollo, agregá cuánto trae y el stock se calcula solo.
			</p>
		{/if}
	</Seccion>
{/if}

<Modal
	bind:open={abierto}
	titulo={editando ? 'Editar presentación' : 'Nueva presentación'}
	descripcion="El stock y el costo se siguen llevando por {unidad}."
	accion={{
		etiqueta: 'Guardar',
		form: 'presentacion-form',
		pendiente: guardando,
		deshabilitada: !nombre.trim() || factorNumero <= 0
	}}
>
	<form id="presentacion-form" class="modal-cuerpo" onsubmit={guardar}>
		<div class="grid gap-bloque sm:grid-cols-2">
			<FormFieldWrapper id="presentacion-nombre" label="Nombre" required>
				<input
					id="presentacion-nombre"
					class="input w-full"
					maxlength="40"
					placeholder="Caja x 100"
					bind:value={nombre}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="presentacion-factor" label="Cuánto trae ({unidad})" required>
				<input
					id="presentacion-factor"
					class="input w-full"
					inputmode="decimal"
					placeholder="100"
					bind:value={factor}
				/>
			</FormFieldWrapper>
		</div>
		{#if editando}
			<p class="text-sm text-suave">
				Cambiar cuánto trae no modifica el stock ni las órdenes de compra ya cargadas.
			</p>
			<div class="flex flex-wrap items-center justify-between gap-grupo">
				<label class="flex items-center gap-grupo text-sm">
					<input type="checkbox" class="checkbox checkbox-sm" bind:checked={activo} />
					Disponible para compras e ingresos
				</label>
				<button type="button" class="btn btn-ghost text-error btn-sm" onclick={eliminar}>
					Eliminar
				</button>
			</div>
		{/if}
	</form>
</Modal>
