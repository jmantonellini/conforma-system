<script lang="ts">
	import { FormFieldWrapper, Modal } from '$lib/ui';
	import { toast } from '$lib/ui/toast.svelte';
	import { mensajeError } from '$lib/utils/errores';
	import { fechaInput } from '$lib/utils/fechas';
	import { SIMBOLO_MONEDA, type Moneda } from '$lib/utils/moneda';
	import { registrarMovimiento, transferirEntreCuentas } from '../tesoreria.remote';

	type Cuenta = { id: number; nombre: string; moneda: Moneda; activa: boolean };
	type Tipo = 'gasto_bancario' | 'ingreso' | 'egreso' | 'ajuste' | 'transferencia';

	let { cuentas }: { cuentas: Cuenta[] } = $props();

	const TIPOS: { valor: Tipo; etiqueta: string }[] = [
		{ valor: 'gasto_bancario', etiqueta: 'Gasto bancario (comisión, impuesto al cheque…)' },
		{ valor: 'egreso', etiqueta: 'Otro egreso' },
		{ valor: 'ingreso', etiqueta: 'Otro ingreso' },
		{ valor: 'transferencia', etiqueta: 'Transferencia entre cuentas propias' },
		{ valor: 'ajuste', etiqueta: 'Ajuste de saldo' }
	];

	let abierto = $state(false);
	let guardando = $state(false);
	let tipo = $state<Tipo>('gasto_bancario');
	let cuentaId = $state('');
	let destinoId = $state('');
	let sentido = $state<'entrada' | 'salida'>('salida');
	let fecha = $state(fechaInput());
	let importe = $state('');
	let importeDestino = $state('');
	let descripcion = $state('');

	const activas = $derived(cuentas.filter((cuenta) => cuenta.activa));
	const origen = $derived(activas.find((cuenta) => String(cuenta.id) === cuentaId));
	const destino = $derived(activas.find((cuenta) => String(cuenta.id) === destinoId));
	const conCambio = $derived(
		tipo === 'transferencia' && !!origen && !!destino && origen.moneda !== destino.moneda
	);

	export function abrir(cuenta?: number, inicial: Tipo = 'gasto_bancario') {
		tipo = inicial;
		cuentaId = cuenta ? String(cuenta) : '';
		destinoId = '';
		sentido = 'salida';
		fecha = fechaInput();
		importe = '';
		importeDestino = '';
		descripcion = '';
		abierto = true;
	}

	const numero = (valor: string) => Number(valor.replace(/\./g, '').replace(',', '.'));

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			if (tipo === 'transferencia') {
				await transferirEntreCuentas({
					origen_id: Number(cuentaId),
					destino_id: Number(destinoId),
					fecha,
					importe: numero(importe),
					importe_destino: conCambio ? numero(importeDestino) : undefined,
					descripcion
				});
			} else {
				await registrarMovimiento({
					cuenta_id: Number(cuentaId),
					tipo,
					sentido,
					fecha,
					importe: numero(importe),
					descripcion
				});
			}
			toast.success('Movimiento registrado');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo registrar el movimiento'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Nuevo movimiento"
	accion={{ etiqueta: 'Registrar', form: 'movimiento-form', pendiente: guardando }}
>
	<form id="movimiento-form" onsubmit={guardar}>
		<FormFieldWrapper label="Tipo" id="movimiento-tipo">
			<select id="movimiento-tipo" class="select" bind:value={tipo}>
				{#each TIPOS as opcion (opcion.valor)}
					<option value={opcion.valor}>{opcion.etiqueta}</option>
				{/each}
			</select>
		</FormFieldWrapper>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper
				label={tipo === 'transferencia' ? 'Desde' : 'Cuenta'}
				id="movimiento-cuenta"
				required
			>
				<select id="movimiento-cuenta" class="select" required bind:value={cuentaId}>
					<option value="">Seleccionar...</option>
					{#each activas as cuenta (cuenta.id)}
						<option value={String(cuenta.id)}>{cuenta.nombre} ({cuenta.moneda})</option>
					{/each}
				</select>
			</FormFieldWrapper>
			{#if tipo === 'transferencia'}
				<FormFieldWrapper label="Hacia" id="movimiento-destino" required>
					<select id="movimiento-destino" class="select" required bind:value={destinoId}>
						<option value="">Seleccionar...</option>
						{#each activas.filter((cuenta) => String(cuenta.id) !== cuentaId) as cuenta (cuenta.id)}
							<option value={String(cuenta.id)}>{cuenta.nombre} ({cuenta.moneda})</option>
						{/each}
					</select>
				</FormFieldWrapper>
			{:else if tipo === 'ajuste'}
				<FormFieldWrapper label="Sentido" id="movimiento-sentido">
					<select id="movimiento-sentido" class="select" bind:value={sentido}>
						<option value="entrada">Suma al saldo</option>
						<option value="salida">Resta al saldo</option>
					</select>
				</FormFieldWrapper>
			{:else}
				<FormFieldWrapper label="Fecha" id="movimiento-fecha">
					<input id="movimiento-fecha" type="date" class="input" required bind:value={fecha} />
				</FormFieldWrapper>
			{/if}
		</div>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper
				label={`Importe${origen ? ` (${SIMBOLO_MONEDA[origen.moneda]})` : ''}`}
				id="movimiento-importe"
				required
			>
				<input
					id="movimiento-importe"
					class="input"
					inputmode="decimal"
					required
					bind:value={importe}
				/>
			</FormFieldWrapper>
			{#if conCambio && destino}
				<FormFieldWrapper
					label={`Ingresa en destino (${SIMBOLO_MONEDA[destino.moneda]})`}
					id="movimiento-importe-destino"
					required
				>
					<input
						id="movimiento-importe-destino"
						class="input"
						inputmode="decimal"
						required
						bind:value={importeDestino}
					/>
				</FormFieldWrapper>
			{:else if tipo === 'transferencia' || tipo === 'ajuste'}
				<FormFieldWrapper label="Fecha" id="movimiento-fecha-2">
					<input id="movimiento-fecha-2" type="date" class="input" required bind:value={fecha} />
				</FormFieldWrapper>
			{/if}
		</div>
		{#if conCambio}
			<FormFieldWrapper label="Fecha" id="movimiento-fecha-3">
				<input id="movimiento-fecha-3" type="date" class="input" required bind:value={fecha} />
			</FormFieldWrapper>
		{/if}
		<FormFieldWrapper
			label="Descripción"
			id="movimiento-descripcion"
			required={tipo !== 'transferencia'}
		>
			<input
				id="movimiento-descripcion"
				class="input"
				maxlength="200"
				required={tipo !== 'transferencia'}
				placeholder={tipo === 'gasto_bancario' ? 'Ej.: Comisión mantenimiento de cuenta' : ''}
				bind:value={descripcion}
			/>
		</FormFieldWrapper>
	</form>
</Modal>
