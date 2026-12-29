<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { Modal, FormSelect, FormTexto, FormFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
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
	const envio = new Envio();
	const conPlan = $derived((await getPlanCuentas()).length > 0);

	const inicial = (cuenta?: Cuenta) => ({
		id: cuenta?.id,
		nombre: cuenta?.nombre ?? '',
		tipo: cuenta?.tipo ?? 'banco',
		moneda: cuenta?.moneda ?? 'ARS',
		banco: cuenta?.banco ?? '',
		numero: cuenta?.numero ?? '',
		cbu: cuenta?.cbu ?? '',
		alias: cuenta?.alias ?? '',
		activa: cuenta?.activa ?? true,
		cuenta_contable_id: cuenta?.cuenta_contable_id ?? null,
		saldo_inicial: cuenta?.saldo_inicial ? formatearDosDecimales(cuenta.saldo_inicial) : '',
		fecha_saldo: fechaInput(cuenta?.fecha_saldo ?? undefined)
	});
	let datos = $state(inicial());

	export function abrir(cuenta?: Cuenta) {
		datos = inicial(cuenta);
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (envio.activo) return;
		const saldo = datos.saldo_inicial.trim() ? parsearNumeroDecimal(datos.saldo_inicial) : 0;
		if (saldo === null) {
			toast.error('El saldo inicial no es un importe válido');
			return;
		}
		await envio.intentar({ error: 'No se pudo guardar la cuenta' }, async () => {
			await guardarCuenta({ ...datos, saldo_inicial: saldo });
			toast.success(datos.id ? 'Cuenta actualizada' : 'Cuenta creada');
			abierto = false;
		});
	}
</script>

<Modal
	bind:open={abierto}
	titulo={datos.id ? 'Editar cuenta' : 'Nueva cuenta'}
	descripcion="Las cajas y cuentas bancarias donde entra y sale el dinero."
	accion={{ etiqueta: 'Guardar', form: 'cuenta-form', pendiente: envio.activo }}
>
	<form id="cuenta-form" onsubmit={guardar}>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormSelect label="Tipo" bind:value={datos.tipo}>
				<option value="banco">Cuenta bancaria</option>
				<option value="caja">Caja (efectivo)</option>
				<option value="inversion">Inversión (FCI, plazo fijo)</option>
			</FormSelect>
			<FormSelect
				label="Moneda"
				opciones={['ARS', 'USD']}
				etiquetas={NOMBRE_MONEDA}
				bind:value={datos.moneda}
			/>
		</div>
		<FormTexto
			label="Nombre"
			required
			maxlength={80}
			placeholder={PLACEHOLDER_NOMBRE[datos.tipo]}
			bind:value={datos.nombre}
		/>
		{#if datos.tipo !== 'caja'}
			<div class="grid gap-4 sm:grid-cols-2">
				<FormTexto label="Banco" maxlength={80} bind:value={datos.banco} />
				<FormTexto label="Número de cuenta" maxlength={40} bind:value={datos.numero} />
				<FormTexto
					label="CBU"
					class="font-mono"
					inputmode="numeric"
					maxlength={30}
					bind:value={datos.cbu}
				/>
				<FormTexto label="Alias" maxlength={40} bind:value={datos.alias} />
			</div>
		{/if}
		<div class="grid gap-4 sm:grid-cols-2">
			<FormTexto
				label="Saldo inicial"
				ayuda="El saldo del extracto antes del primer movimiento cargado"
				inputmode="decimal"
				placeholder="0"
				bind:value={datos.saldo_inicial}
			/>
			<FormFecha label="A la fecha" bind:value={datos.fecha_saldo} />
		</div>
		{#if conPlan}
			<SelectorCuentaContable id="cuenta-contable" bind:valor={datos.cuenta_contable_id} />
		{/if}
		{#if datos.id}
			<label class="label gap-2 text-sm">
				<input type="checkbox" class="toggle toggle-sm" bind:checked={datos.activa} />
				Cuenta activa
			</label>
		{/if}
	</form>
</Modal>
