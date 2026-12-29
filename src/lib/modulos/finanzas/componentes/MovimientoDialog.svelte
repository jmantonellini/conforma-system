<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { FormFieldWrapper, Modal, CampoFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { SIMBOLO_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import { getChequesPropios } from '../pagos.remote';
	import { registrarMovimiento, transferirEntreCuentas } from '../tesoreria.remote';
	import type { TipoCuenta } from '../tipos';
	import { getPlanCuentas } from '../contabilidad.remote';
	import SelectorCuentaContable from './SelectorCuentaContable.svelte';
	import NumeroChequePropio from './NumeroChequePropio.svelte';

	type Cuenta = {
		id: number;
		nombre: string;
		moneda: Moneda;
		activa: boolean;
		tipo: TipoCuenta;
	};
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
	let conCheque = $state(false);
	let numeroCheque = $state('');
	let fechaPagoCheque = $state(fechaInput());
	let electronico = $state(false);
	let contable = $state<number | null>(null);
	const conPlan = $derived((await getPlanCuentas()).length > 0);
	const exigeCuenta = $derived(tipo === 'egreso' || tipo === 'ingreso');

	const activas = $derived(cuentas.filter((cuenta) => cuenta.activa));
	const origen = $derived(activas.find((cuenta) => String(cuenta.id) === cuentaId));
	const destino = $derived(activas.find((cuenta) => String(cuenta.id) === destinoId));
	const admiteCheque = $derived(tipo === 'egreso' && origen?.tipo === 'banco');
	const conCambio = $derived(
		tipo === 'transferencia' && !!origen && !!destino && origen.moneda !== destino.moneda
	);

	export function abrir(
		cuenta?: number,
		inicial: Tipo = 'gasto_bancario',
		{ cheque = false }: { cheque?: boolean } = {}
	) {
		tipo = inicial;
		conCheque = cheque;
		numeroCheque = '';
		fechaPagoCheque = fechaInput();
		electronico = false;
		contable = null;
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
		if (conPlan && exigeCuenta && !contable) return toast.error('Elegí la cuenta contable');
		await intentar(
			{
				exito: 'Movimiento registrado',
				error: 'No se pudo registrar el movimiento',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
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
						descripcion,
						cuenta_contable_id: contable ?? undefined,
						cheque:
							admiteCheque && conCheque
								? { numero: numeroCheque, fecha_pago: fechaPagoCheque, electronico }
								: undefined
					});
				}
				if (admiteCheque && conCheque) {
					await Promise.all([
						getChequesPropios('pendientes').refresh(),
						getChequesPropios('todos').refresh()
					]);
				}
				abierto = false;
			}
		);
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
					<CampoFecha id="movimiento-fecha" required bind:value={fecha} />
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
					<CampoFecha id="movimiento-fecha-2" required bind:value={fecha} />
				</FormFieldWrapper>
			{/if}
		</div>
		{#if conCambio}
			<FormFieldWrapper label="Fecha" id="movimiento-fecha-3">
				<CampoFecha id="movimiento-fecha-3" required bind:value={fecha} />
			</FormFieldWrapper>
		{/if}
		{#if admiteCheque}
			<label class="label">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={conCheque} />
				Pagado con cheque propio
			</label>
			{#if conCheque}
				<div class="grid gap-4 sm:grid-cols-3">
					<NumeroChequePropio
						id="movimiento-cheque-numero"
						cuentaId={origen?.id}
						{electronico}
						bind:value={numeroCheque}
					/>
					<FormFieldWrapper label="Fecha de pago" id="movimiento-cheque-fecha" required>
						<CampoFecha id="movimiento-cheque-fecha" required bind:value={fechaPagoCheque} />
					</FormFieldWrapper>
					<label class="label self-end pb-2">
						<input type="checkbox" class="checkbox checkbox-sm" bind:checked={electronico} />
						E-cheq
					</label>
				</div>
			{/if}
		{/if}
		{#if conPlan && tipo !== 'transferencia'}
			<SelectorCuentaContable
				id="movimiento-contable"
				label={exigeCuenta ? 'Cuenta contable' : 'Cuenta contable (vacía = la automática)'}
				bind:valor={contable}
			/>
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
				placeholder={tipo === 'gasto_bancario'
					? 'Ej.: Comisión mantenimiento de cuenta'
					: conCheque && admiteCheque
						? 'Ej.: Cuota Asociación de Industriales Metalúrgicos'
						: ''}
				bind:value={descripcion}
			/>
		</FormFieldWrapper>
	</form>
</Modal>
