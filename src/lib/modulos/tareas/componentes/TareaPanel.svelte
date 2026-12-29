<script lang="ts">
	import { alEnviar } from '#lib/ui/acciones.ts';
	import { FormErrors, FormSelect, FormTexto, Modal } from '#lib/ui/index.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { page } from '$app/state';
	import { guardarTarea, type TareaListada } from '../tareas.remote';
	import ComentariosTarea from './ComentariosTarea.svelte';
	import { ESTADOS_TAREA, EstadosTarea, PRIORIDADES_TAREA, Prioridades } from '../tipos';

	type Empleado = { id: number; nombre: string; apellido: string | null };

	let { empleados }: { empleados: Empleado[] } = $props();

	let abierto = $state(false);
	let tarea = $state<TareaListada | null>(null);
	let clave = $state(0);

	const form = $derived(guardarTarea.for(tarea ? String(tarea.id) : `nueva-${clave}`));
	const prioridadElegida = $derived(
		form.fields.prioridad.value() ?? tarea?.prioridad ?? Prioridades.MEDIA
	);
	const idForm = $derived(`tarea-${tarea?.id ?? 'nueva'}`);
	const usuarioId = $derived(page.data.user?.id ?? null);
	const puedeCambiarPrivada = $derived(!tarea || tarea.creada_por_id === usuarioId);

	export function abrir(seleccionada: TareaListada | null = null) {
		tarea = seleccionada;
		if (!seleccionada) clave++;
		abierto = true;
	}

	const fechaInput = (fecha: Date | null) =>
		fecha ? new Date(fecha).toISOString().slice(0, 10) : '';
</script>

<Modal
	bind:open={abierto}
	lateral
	titulo={tarea ? 'Editar tarea' : 'Nueva tarea'}
	descripcion={tarea?.creada_por
		? `Creada por ${tarea.creada_por} el ${formatearFecha(tarea.created_at)}`
		: undefined}
	accion={{
		etiqueta: tarea ? 'Guardar cambios' : 'Crear tarea',
		form: idForm,
		pendiente: !!form.pending
	}}
>
	{#key idForm}
		<form
			id={idForm}
			{...form.enhance(
				alEnviar({
					exito: () => (tarea ? 'Tarea actualizada' : 'Tarea creada'),
					invalido: 'Revisá los datos de la tarea',
					error: () => 'No se pudo guardar la tarea',
					despues: () => (abierto = false)
				})
			)}
		>
			<input {...form.fields.id.as('hidden', tarea ? String(tarea.id) : '')} />
			<FormTexto
				id="tarea-titulo"
				label="Título"
				campo={form.fields.titulo.as('text', tarea?.titulo ?? '')}
				asterisco
			/>

			<FormTexto
				id="tarea-descripcion"
				label="Descripción"
				class="field-sizing-content max-h-[60vh] min-h-40"
				rows={8}
				campo={form.fields.descripcion.as('text', tarea?.descripcion ?? '')}
			/>

			<div class="campo">
				<span class="text-sm font-medium text-fuerte">Prioridad</span>
				<div class="flex gap-2">
					{#each PRIORIDADES_TAREA as prioridad (prioridad.valor)}
						<input
							class="btn rounded-full btn-sm"
							aria-label={prioridad.etiqueta}
							{...form.fields.prioridad.as('radio', prioridad.valor)}
							checked={prioridadElegida === prioridad.valor}
						/>
					{/each}
				</div>
			</div>

			<div class="grid gap-4 sm:grid-cols-2">
				<FormTexto
					id="tarea-entrega"
					label="Fecha de entrega"
					campo={form.fields.fecha_entrega.as('date', fechaInput(tarea?.fecha_entrega ?? null))}
				/>
				<FormSelect
					id="tarea-estado"
					label="Estado"
					campo={form.fields.estado.as('select', tarea?.estado ?? EstadosTarea.PENDIENTE)}
				>
					{#each ESTADOS_TAREA as estado (estado.valor)}
						<option value={estado.valor}>{estado.etiqueta}</option>
					{/each}
				</FormSelect>
			</div>

			<FormSelect
				id="tarea-asignado"
				label="Responsable"
				campo={form.fields.asignado_a.as(
					'select',
					tarea?.asignado_a ? String(tarea.asignado_a) : ''
				)}
				vacia="Sin asignar"
				lista={empleados}
			/>

			<label class="label items-start gap-3 text-sm">
				<input
					class="toggle mt-0.5 toggle-sm"
					{...form.fields.privada.as('checkbox')}
					checked={form.fields.privada.value() ?? tarea?.privada ?? false}
					disabled={!puedeCambiarPrivada}
				/>
				<span class="whitespace-normal">
					<span class="font-medium text-fuerte">Tarea privada</span>
					<span class="block text-xs text-suave">
						{puedeCambiarPrivada
							? 'Solo la ves vos y la persona responsable. Si no, la ve todo el equipo.'
							: 'Solo quien creó la tarea puede cambiar si es privada.'}
					</span>
				</span>
			</label>

			{#if tarea?.completada_at}
				<p class="text-xs text-suave">
					Completada el {formatearFecha(tarea.completada_at)}
				</p>
			{/if}
			<FormErrors {form} />
		</form>
		{#if tarea}
			<ComentariosTarea tareaId={tarea.id} {usuarioId} />
		{/if}
	{/key}
</Modal>
