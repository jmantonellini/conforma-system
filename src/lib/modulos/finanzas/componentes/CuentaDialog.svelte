<script lang="ts">
	import { FormFieldWrapper, Modal, CampoFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { NOMBRE_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import { formatearDosDecimales, parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import { guardarCuenta } from '../tesoreria.remote';
	import type { TipoCuenta } from '../tipos';
	import { getPlanCuentas } from '../contabilidad.remote';
	import SelectorCuentaContable from './SelectorCuentaContable.svelte';

	type Cuenta = {
		id: number;
		nombre: string;
		tipo: TipoCuenta;
		moneda: Moneda;
		banco: string | null;
		numero: string | null;
		cbu: string | null;
		alias: string | null;
		activa: boolean;
		cuenta_contable_id: number | null;
		saldo_inicial: number | null;
		fecha_saldo: Date | string | null;
	};

	const PLACEHOLDER_NOMBRE: Record<TipoCuenta, string> = {
		banco: 'Ej.: Credicoop cuenta corriente',
		caja: 'Ej.: Caja oficina',
		inversion: 'Ej.: FCI Credicoop'
	};

	let abierto = $state(false);
	let guardando = $state(false);
	let id = $state<number | undefined>();
	let nombre = $state('');
	let tipo = $state<TipoCuenta>('banco');
	let moneda = $state<Moneda>('ARS');
	let banco = $state('');
	let numero = $state('');
	let cbu = $state('');
	let alias = $state('');
	let activa = $state(true);
	let contable = $state<number | null>(null);
	const conPlan = $derived((await getPlanCuentas()).length > 0);
	let saldoInicial = $state('');
	let fechaSaldo = $state(fechaInput());

	export function abrir(cuenta?: Cuenta) {
		id = cuenta?.id;
		nombre = cuenta?.nombre ?? '';
		tipo = cuenta?.tipo ?? 'banco';
		moneda = cuenta?.moneda ?? 'ARS';
		banco = cuenta?.banco ?? '';
		numero = cuenta?.numero ?? '';
		cbu = cuenta?.cbu ?? '';
		alias = cuenta?.alias ?? '';
		activa = cuenta?.activa ?? true;
		contable = cuenta?.cuenta_contable_id ?? null;
		saldoInicial = cuenta?.saldo_inicial ? formatearDosDecimales(cuenta.saldo_inicial) : '';
		fechaSaldo = fechaInput(cuenta?.fecha_saldo ?? undefined);
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		const saldo = saldoInicial.trim() ? parsearNumeroDecimal(saldoInicial) : 0;
		if (saldo === null) {
			toast.error('El saldo inicial no es un importe válido');
			return;
		}
		guardando = true;
		try {
			await guardarCuenta({
				id,
				nombre,
				tipo,
				moneda,
				banco,
				numero,
				cbu,
				alias,
				activa,
				cuenta_contable_id: contable,
				saldo_inicial: saldo,
				fecha_saldo: fechaSaldo
			});
			toast.success(id ? 'Cuenta actualizada' : 'Cuenta creada');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar la cuenta'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo={id ? 'Editar cuenta' : 'Nueva cuenta'}
	descripcion="Las cajas y cuentas bancarias donde entra y sale el dinero."
	accion={{ etiqueta: 'Guardar', form: 'cuenta-form', pendiente: guardando }}
>
	<form id="cuenta-form" onsubmit={guardar}>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper label="Tipo" id="cuenta-tipo">
				<select id="cuenta-tipo" class="select" bind:value={tipo}>
					<option value="banco">Cuenta bancaria</option>
					<option value="caja">Caja (efectivo)</option>
					<option value="inversion">Inversión (FCI, plazo fijo)</option>
				</select>
			</FormFieldWrapper>
			<FormFieldWrapper label="Moneda" id="cuenta-moneda">
				<select id="cuenta-moneda" class="select" bind:value={moneda}>
					<option value="ARS">{NOMBRE_MONEDA.ARS}</option>
					<option value="USD">{NOMBRE_MONEDA.USD}</option>
				</select>
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper label="Nombre" id="cuenta-nombre" required>
			<input
				id="cuenta-nombre"
				class="input"
				required
				maxlength="80"
				placeholder={PLACEHOLDER_NOMBRE[tipo]}
				bind:value={nombre}
			/>
		</FormFieldWrapper>
		{#if tipo !== 'caja'}
			<div class="grid gap-4 sm:grid-cols-2">
				<FormFieldWrapper label="Banco" id="cuenta-banco">
					<input id="cuenta-banco" class="input" maxlength="80" bind:value={banco} />
				</FormFieldWrapper>
				<FormFieldWrapper label="Número de cuenta" id="cuenta-numero">
					<input id="cuenta-numero" class="input" maxlength="40" bind:value={numero} />
				</FormFieldWrapper>
				<FormFieldWrapper label="CBU" id="cuenta-cbu">
					<input
						id="cuenta-cbu"
						class="input font-mono"
						inputmode="numeric"
						maxlength="30"
						bind:value={cbu}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper label="Alias" id="cuenta-alias">
					<input id="cuenta-alias" class="input" maxlength="40" bind:value={alias} />
				</FormFieldWrapper>
			</div>
		{/if}
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper
				label="Saldo inicial"
				id="cuenta-saldo"
				ayuda="El saldo del extracto antes del primer movimiento cargado"
			>
				<input
					id="cuenta-saldo"
					class="input"
					inputmode="decimal"
					placeholder="0"
					bind:value={saldoInicial}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper label="A la fecha" id="cuenta-fecha-saldo">
				<CampoFecha id="cuenta-fecha-saldo" bind:value={fechaSaldo} />
			</FormFieldWrapper>
		</div>
		{#if conPlan}
			<SelectorCuentaContable id="cuenta-contable" bind:valor={contable} />
		{/if}
		{#if id}
			<label class="label gap-2 text-sm">
				<input type="checkbox" class="toggle toggle-sm" bind:checked={activa} />
				Cuenta activa
			</label>
		{/if}
	</form>
</Modal>
