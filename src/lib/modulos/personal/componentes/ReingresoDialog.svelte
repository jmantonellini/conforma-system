<script lang="ts">
	import { page } from '$app/state';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { FormFecha, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { reincorporar, type getFichaEmpleado } from '../personal.remote';
	import { nombreCompleto } from '../tipos';

	let { empleado }: { empleado: Awaited<ReturnType<typeof getFichaEmpleado>> } = $props();

	const uid = $props.id();
	const envio = new Envio();
	let abierto = $state(false);
	let porError = $state(false);
	let fecha = $state('');
	let activar = $state(false);

	const usuarioInactivo = $derived(
		empleado.usuario?.activo === false &&
			can(page.data.user, page.data.permisos, 'configuracion', 'edit')
			? empleado.usuario
			: null
	);

	export function abrir() {
		porError = false;
		fecha = fechaInput();
		activar = !!usuarioInactivo;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		await envio.intentar({ error: 'No se pudo reincorporar' }, async () => {
			await reincorporar({
				id: empleado.id,
				fecha: porError ? null : fecha,
				activar_usuario: activar
			});
			toast.success(porError ? 'Baja deshecha' : 'Empleado reincorporado');
			abierto = false;
		});
	}
</script>

<Modal
	bind:open={abierto}
	titulo={`Reincorporar a ${nombreCompleto(empleado)}`}
	descripcion="Las fechas del período anterior quedan en el historial."
	accion={{
		etiqueta: porError ? 'Deshacer la baja' : 'Reincorporar',
		form: `${uid}-form`,
		pendiente: envio.activo,
		deshabilitada: !porError && !fecha
	}}
>
	<form id="{uid}-form" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<label class="label gap-2 text-base-content">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={porError} />
			La baja se cargó por error
		</label>
		{#if !porError}
			<FormFecha
				label="Nueva fecha de ingreso"
				min={empleado.fecha_baja ? fechaInput(empleado.fecha_baja) : undefined}
				bind:value={fecha}
				required
			/>
		{/if}
		{#if usuarioInactivo}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={activar} />
				Volver a activar su usuario ({usuarioInactivo.username})
			</label>
		{/if}
	</form>
</Modal>
