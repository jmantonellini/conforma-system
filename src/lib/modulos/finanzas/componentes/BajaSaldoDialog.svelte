<script lang="ts">
	import { FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { MONEDAS, type Moneda } from '#lib/utils/moneda.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { darDeBajaSaldo } from '../cobranzas.remote';

	let {
		contactoId,
		pedidos,
		facturas
	}: {
		contactoId: number;
		pedidos: { id: number; numero: string; fecha: Date; moneda: Moneda; saldo: number }[];
		facturas: { id: number; codigo: string; fecha: Date; saldo: number }[];
	} = $props();

	let abierto = $state(false);
	let guardando = $state(false);
	let motivo = $state('');
	let elegidos = $state<string[]>([]);

	const filas = $derived(
		[
			...facturas.map((f) => ({
				clave: `f${f.id}`,
				codigo: f.codigo,
				fecha: f.fecha,
				moneda: 'ARS' as Moneda,
				saldo: f.saldo
			})),
			...pedidos.map((p) => ({
				clave: `p${p.id}`,
				codigo: p.numero,
				fecha: p.fecha,
				moneda: p.moneda,
				saldo: p.saldo
			}))
		].sort((a, b) => a.fecha.getTime() - b.fecha.getTime())
	);
	const totales = $derived(
		MONEDAS.map((moneda) => ({
			moneda,
			total: filas
				.filter((f) => f.moneda === moneda && elegidos.includes(f.clave))
				.reduce((suma, f) => suma + f.saldo, 0)
		})).filter((t) => t.total > 0)
	);

	export function abrir() {
		motivo = '';
		elegidos = [];
		abierto = true;
	}

	const idsDe = (prefijo: 'p' | 'f') =>
		elegidos.filter((c) => c.startsWith(prefijo)).map((c) => Number(c.slice(1)));

	async function guardar() {
		if (guardando) return;
		guardando = true;
		try {
			await darDeBajaSaldo({
				contacto_id: contactoId,
				motivo,
				pedidos: idsDe('p'),
				facturas: idsDe('f')
			});
			toast.success('Saldo dado de baja');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo dar de baja el saldo'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Dar de baja saldo"
	descripcion="Para deudas que no se van a cobrar o que ya estaban saldadas. No entra dinero a la caja ni al banco, y se puede anular."
	ancho="lg"
	accion={{
		etiqueta: 'Dar de baja',
		onclick: guardar,
		pendiente: guardando,
		peligro: true,
		deshabilitada: !elegidos.length || !motivo.trim()
	}}
>
	<div class="max-h-80 overflow-auto rounded-box border border-base-300">
		<table class="table table-sm">
			<thead>
				<tr>
					<th class="w-0">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							aria-label="Elegir todo"
							checked={filas.length > 0 && elegidos.length === filas.length}
							onchange={(event) =>
								(elegidos = event.currentTarget.checked ? filas.map((f) => f.clave) : [])}
						/>
					</th>
					<th>Pedido o factura</th>
					<th>Fecha</th>
					<th class="text-right">Saldo</th>
				</tr>
			</thead>
			<tbody>
				{#each filas as fila (fila.clave)}
					<tr>
						<td>
							<input
								type="checkbox"
								class="checkbox checkbox-sm"
								aria-label={`Elegir ${fila.codigo}`}
								value={fila.clave}
								bind:group={elegidos}
							/>
						</td>
						<td class="font-mono">{fila.codigo}</td>
						<td class="text-suave">{formatearFecha(fila.fecha)}</td>
						<td class="numero">{formatearMoneda(fila.saldo, fila.moneda)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if totales.length}
		<p class="text-sm">
			Se dan de baja
			<strong class="tabular-nums">
				{totales.map((t) => formatearMoneda(t.total, t.moneda)).join(' + ')}
			</strong>
		</p>
	{/if}
	<FormFieldWrapper label="Motivo" id="baja-motivo" required>
		<input
			id="baja-motivo"
			class="input"
			maxlength="200"
			placeholder="Ej.: cobrada en 2024, sin registrar en el sistema anterior"
			bind:value={motivo}
		/>
	</FormFieldWrapper>
</Modal>
