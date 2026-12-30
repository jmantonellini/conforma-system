<script lang="ts">
	import { page } from '$app/state';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { FormFecha, FormTexto, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { darDeBaja, type getFichaEmpleado } from '../personal.remote';
	import { MOTIVOS_BAJA, nombreCompleto } from '../tipos';

	let { empleado }: { empleado: Awaited<ReturnType<typeof getFichaEmpleado>> } = $props();

	const uid = $props.id();
	const envio = new Envio();
	let abierto = $state(false);
	let fecha = $state('');
	let motivo = $state('');
	let desactivar = $state(false);

	const corrige = $derived(empleado.activo === false);
	const conUsuario = $derived(empleado.usuario?.activo !== false ? empleado.usuario : null);
	const administraUsuarios = $derived(
		can(page.data.user, page.data.permisos, 'configuracion', 'edit') &&
			conUsuario?.id !== page.data.user?.id
	);

	export function abrir() {
		fecha = fechaInput(empleado.fecha_baja ?? new Date());
		motivo = empleado.motivo_baja ?? '';
		desactivar = !!conUsuario && administraUsuarios;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		await envio.intentar({ error: 'No se pudo registrar la baja' }, async () => {
			await darDeBaja({ id: empleado.id, fecha, motivo, desactivar_usuario: desactivar });
			toast.success(corrige ? 'Baja corregida' : 'Baja registrada');
			abierto = false;
		});
	}
</script>

<Modal
	bind:open={abierto}
	titulo={corrige ? 'Corregir la baja' : `Dar de baja a ${nombreCompleto(empleado)}`}
	descripcion={corrige
		? undefined
		: 'Deja de aparecer para elegir en el resto del sistema. La ficha y sus archivos se conservan.'}
	accion={{
		etiqueta: corrige ? 'Guardar cambios' : 'Dar de baja',
		form: `${uid}-form`,
		pendiente: envio.activo,
		deshabilitada: !fecha,
		peligro: !corrige
	}}
>
	<form id="{uid}-form" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<FormFecha
			label="Fecha de baja"
			min={empleado.fecha_ingreso ? fechaInput(empleado.fecha_ingreso) : undefined}
			max={fechaInput()}
			bind:value={fecha}
			required
		/>
		<FormTexto
			label="Motivo"
			list="{uid}-motivos"
			maxlength={300}
			placeholder="Renuncia, fin de contrato..."
			bind:value={motivo}
		/>
		<datalist id="{uid}-motivos">
			{#each MOTIVOS_BAJA as opcion (opcion)}<option value={opcion}></option>{/each}
		</datalist>
		{#if conUsuario && administraUsuarios}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={desactivar} />
				Desactivar su usuario ({conUsuario.username})
			</label>
		{:else if conUsuario}
			<div role="note" class="alert alert-soft alert-warning">
				Sigue pudiendo entrar al sistema con el usuario {conUsuario.username}: avisale a quien
				administra los usuarios.
			</div>
		{/if}
		{#if !corrige && empleado.aCargo.length}
			<div role="note" class="alert alert-soft alert-info">
				Tiene {empleado.aCargo.length}
				{empleado.aCargo.length === 1 ? 'persona' : 'personas'} a cargo. Acordate de asignarles otro responsable.
			</div>
		{/if}
	</form>
</Modal>
