<script lang="ts">
	import { CampoFecha, FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { corregirChequePropio, reponerCheque } from '../pagos.remote';

	type Cheque = { id: number; numero: string; fecha_pago: Date; electronico: boolean };

	let abierto = $state(false);
	let guardando = $state(false);
	let modo = $state<'corregir' | 'reponer'>('corregir');
	let chequeId = $state(0);
	let anterior = $state('');
	let numero = $state('');
	let fechaPago = $state(fechaInput());
	let electronico = $state(false);

	export function abrir(cheque: Cheque, accion: 'corregir' | 'reponer') {
		modo = accion;
		chequeId = cheque.id;
		anterior = cheque.numero;
		numero = accion === 'corregir' ? cheque.numero : '';
		fechaPago = accion === 'corregir' ? fechaInput(cheque.fecha_pago) : fechaInput();
		electronico = cheque.electronico;
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			const datos = { cheque_id: chequeId, numero, fecha_pago: fechaPago, electronico };
			if (modo === 'corregir') await corregirChequePropio(datos);
			else await reponerCheque(datos);
			toast.success(modo === 'corregir' ? 'Cheque corregido' : 'Cheque repuesto');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar el cheque'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo={modo === 'corregir' ? 'Corregir cheque' : 'Reponer cheque'}
	descripcion={modo === 'corregir'
		? 'Cambia también en la orden de pago y en el movimiento del banco.'
		: `El cheque N° ${anterior} queda caducado y el nuevo, por el mismo importe, ocupa su lugar en la orden de pago.`}
	accion={{
		etiqueta: modo === 'corregir' ? 'Guardar' : 'Reponer',
		form: 'cheque-propio-form',
		pendiente: guardando
	}}
>
	<form id="cheque-propio-form" onsubmit={guardar}>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper
				label={modo === 'corregir' ? 'Número' : 'Número nuevo'}
				id="cheque-numero"
				required
			>
				<input
					id="cheque-numero"
					class="input font-mono"
					required
					maxlength="30"
					bind:value={numero}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper label="Fecha de pago" id="cheque-fecha" required>
				<CampoFecha id="cheque-fecha" required bind:value={fechaPago} />
			</FormFieldWrapper>
		</div>
		<label class="label gap-2 text-sm">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={electronico} />
			Es un e-cheq
		</label>
	</form>
</Modal>
