<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { FormFieldWrapper, Modal, CampoFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput, formatearFecha } from '#lib/utils/fechas.ts';
	import type { Moneda } from '#lib/utils/moneda.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { depositarCheque, rechazarCheque, venderCheque } from '../tesoreria.remote';
	import type { TipoCuenta } from '../tipos';

	type Cuenta = {
		id: number;
		nombre: string;
		tipo: TipoCuenta;
		moneda: Moneda;
		activa: boolean;
	};
	type Cheque = {
		id: number;
		banco: string;
		numero: string;
		importe: number;
		moneda: Moneda;
		fecha_pago: Date;
		electronico: boolean;
	};
	type Accion = 'depositar' | 'vender' | 'rechazar';

	let { cuentas, alTerminar }: { cuentas: Cuenta[]; alTerminar?: () => unknown } = $props();

	const TITULO: Record<Accion, string> = {
		depositar: 'Depositar cheque',
		vender: 'Vender cheque',
		rechazar: 'Registrar rechazo'
	};

	let abierto = $state(false);
	let guardando = $state(false);
	let accion = $state<Accion>('depositar');
	let cheque = $state<Cheque | null>(null);
	let cuentaId = $state('');
	let fecha = $state(fechaInput());
	let acreditado = $state('');
	let entidad = $state('');
	let motivo = $state('');

	const opciones = $derived(
		cuentas.filter(
			(cuenta) =>
				cuenta.activa &&
				cuenta.moneda === cheque?.moneda &&
				(accion === 'vender' || cuenta.tipo === 'banco')
		)
	);
	const costo = $derived(
		cheque && acreditado ? cheque.importe - Number(acreditado.replace(',', '.')) : 0
	);

	export function abrir(nuevo: Cheque, tipo: Accion) {
		cheque = nuevo;
		accion = tipo;
		fecha = fechaInput();
		acreditado = '';
		entidad = '';
		motivo = '';
		const bancos = cuentas.filter(
			(cuenta) => cuenta.activa && cuenta.tipo === 'banco' && cuenta.moneda === nuevo.moneda
		);
		cuentaId = bancos.length === 1 ? String(bancos[0].id) : '';
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (!cheque || guardando) return;
		const chequeId = cheque.id;
		await intentar(
			{ error: 'No se pudo registrar', pendiente: (activo) => (guardando = activo) },
			async () => {
				if (accion === 'depositar') {
					await depositarCheque({ cheque_id: chequeId, cuenta_id: Number(cuentaId), fecha });
					toast.success('Cheque depositado. Se acredita al conciliar el banco.');
				} else if (accion === 'vender') {
					await venderCheque({
						cheque_id: chequeId,
						cuenta_id: Number(cuentaId),
						fecha,
						acreditado: Number(acreditado.replace(',', '.')),
						entidad
					});
					toast.success('Venta registrada');
				} else {
					await rechazarCheque({ cheque_id: chequeId, fecha, motivo });
					toast.success('Rechazo registrado. El importe vuelve a la deuda del cliente.');
				}
				abierto = false;
				await alTerminar?.();
			}
		);
	}
</script>

<Modal
	bind:open={abierto}
	titulo={TITULO[accion]}
	descripcion={cheque
		? `${cheque.electronico ? 'E-cheq' : 'Cheque'} ${cheque.banco} N° ${cheque.numero} · ${formatearMoneda(cheque.importe, cheque.moneda)} · cobro ${formatearFecha(cheque.fecha_pago)}`
		: undefined}
	accion={{
		etiqueta: TITULO[accion],
		form: 'cheque-form',
		pendiente: guardando,
		peligro: accion === 'rechazar'
	}}
>
	<form id="cheque-form" onsubmit={guardar}>
		{#if accion !== 'rechazar'}
			<FormFieldWrapper
				label={accion === 'depositar' ? 'Cuenta donde se deposita' : 'Cuenta donde se acredita'}
				id="cheque-cuenta"
				required
			>
				<select id="cheque-cuenta" class="select" required bind:value={cuentaId}>
					<option value="">Seleccionar...</option>
					{#each opciones as cuenta (cuenta.id)}
						<option value={String(cuenta.id)}>{cuenta.nombre}</option>
					{/each}
				</select>
			</FormFieldWrapper>
		{/if}
		<FormFieldWrapper label="Fecha" id="cheque-fecha">
			<CampoFecha id="cheque-fecha" required bind:value={fecha} />
		</FormFieldWrapper>
		{#if accion === 'vender'}
			<div class="grid gap-4 sm:grid-cols-2">
				<FormFieldWrapper label="Importe acreditado" id="cheque-acreditado" required>
					<input
						id="cheque-acreditado"
						class="input"
						inputmode="decimal"
						required
						bind:value={acreditado}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper label="Comprador" id="cheque-entidad" ayuda="Financiera o banco">
					<input id="cheque-entidad" class="input" maxlength="80" bind:value={entidad} />
				</FormFieldWrapper>
			</div>
			{#if cheque && costo > 0}
				<p class="text-sm text-suave">
					Intereses y gastos: <strong>{formatearMoneda(costo, cheque.moneda)}</strong>. Se registran
					como gasto en la misma cuenta.
				</p>
			{/if}
		{:else if accion === 'rechazar'}
			<FormFieldWrapper label="Motivo" id="cheque-motivo" required>
				<input
					id="cheque-motivo"
					class="input"
					maxlength="200"
					required
					placeholder="Ej.: sin fondos"
					bind:value={motivo}
				/>
			</FormFieldWrapper>
			<p class="text-sm text-suave">
				El importe vuelve a figurar como deuda en la cuenta corriente del cliente.
			</p>
		{/if}
	</form>
</Modal>
