<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { Modal, FormSelect, FormFecha, FormTexto } from '#lib/ui/index.ts';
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
	const envio = new Envio();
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
		if (envio.activo) return;
		if (conPlan && exigeCuenta && !contable) return toast.error('Elegí la cuenta contable');
		await envio.intentar(
			{ exito: 'Movimiento registrado', error: 'No se pudo registrar el movimiento' },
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
	accion={{ etiqueta: 'Registrar', form: 'movimiento-form', pendiente: envio.activo }}
>
	<form id="movimiento-form" onsubmit={guardar}>
		<FormSelect label="Tipo" bind:value={tipo}>
			{#each TIPOS as opcion (opcion.valor)}
				<option value={opcion.valor}>{opcion.etiqueta}</option>
			{/each}
		</FormSelect>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormSelect
				label={tipo === 'transferencia' ? 'Desde' : 'Cuenta'}
				required
				bind:value={cuentaId}
				vacia="Seleccionar..."
			>
				{#each activas as cuenta (cuenta.id)}
					<option value={String(cuenta.id)}>{cuenta.nombre} ({cuenta.moneda})</option>
				{/each}
			</FormSelect>
			{#if tipo === 'transferencia'}
				<FormSelect label="Hacia" required bind:value={destinoId} vacia="Seleccionar...">
					{#each activas.filter((cuenta) => String(cuenta.id) !== cuentaId) as cuenta (cuenta.id)}
						<option value={String(cuenta.id)}>{cuenta.nombre} ({cuenta.moneda})</option>
					{/each}
				</FormSelect>
			{:else if tipo === 'ajuste'}
				<FormSelect label="Sentido" bind:value={sentido}>
					<option value="entrada">Suma al saldo</option>
					<option value="salida">Resta al saldo</option>
				</FormSelect>
			{:else}
				<FormFecha label="Fecha" required asterisco={false} bind:value={fecha} />
			{/if}
		</div>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormTexto
				label={`Importe${origen ? ` (${SIMBOLO_MONEDA[origen.moneda]})` : ''}`}
				required
				inputmode="decimal"
				bind:value={importe}
			/>
			{#if conCambio && destino}
				<FormTexto
					label={`Ingresa en destino (${SIMBOLO_MONEDA[destino.moneda]})`}
					required
					inputmode="decimal"
					bind:value={importeDestino}
				/>
			{:else if tipo === 'transferencia' || tipo === 'ajuste'}
				<FormFecha label="Fecha" required asterisco={false} bind:value={fecha} />
			{/if}
		</div>
		{#if conCambio}
			<FormFecha label="Fecha" required asterisco={false} bind:value={fecha} />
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
					<FormFecha label="Fecha de pago" required bind:value={fechaPagoCheque} />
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
		<FormTexto
			label="Descripción"
			required={tipo !== 'transferencia'}
			maxlength={200}
			placeholder={tipo === 'gasto_bancario'
				? 'Ej.: Comisión mantenimiento de cuenta'
				: conCheque && admiteCheque
					? 'Ej.: Cuota Asociación de Industriales Metalúrgicos'
					: ''}
			bind:value={descripcion}
		/>
	</form>
</Modal>
