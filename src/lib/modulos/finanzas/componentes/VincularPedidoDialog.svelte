<script lang="ts">
	import { FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { getPedidosVinculables, vincularFacturaPedido } from '../facturas.remote';

	let { facturaId }: { facturaId: number } = $props();

	let abierto = $state(false);
	let guardando = $state(false);
	let elegido = $state('');
	const pedidos = $derived(abierto ? await getPedidosVinculables(facturaId) : []);

	export function abrir() {
		elegido = '';
		abierto = true;
	}

	async function guardar() {
		if (guardando) return;
		guardando = true;
		try {
			await vincularFacturaPedido({ factura_id: facturaId, pedido_id: Number(elegido) });
			toast.success('Factura vinculada al pedido');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo vincular la factura'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Vincular a pedido"
	descripcion="La factura pasa a ser parte del pedido: la deuda se cuenta una sola vez, en el pedido."
	accion={{
		etiqueta: 'Vincular',
		onclick: guardar,
		pendiente: guardando,
		deshabilitada: !elegido
	}}
>
	<FormFieldWrapper label="Pedido del cliente" id="vincular-pedido" required>
		<select id="vincular-pedido" class="select w-full" bind:value={elegido}>
			<option value="" disabled>
				{pedidos.length ? 'Elegí un pedido' : 'El cliente no tiene pedidos'}
			</option>
			{#each pedidos as pedido (pedido.id)}
				<option value={String(pedido.id)}>
					{pedido.numero} · {pedido.fecha ? formatearFecha(pedido.fecha) : ''} · {formatearMoneda(
						pedido.total ?? 0,
						pedido.moneda
					)}
				</option>
			{/each}
		</select>
	</FormFieldWrapper>
</Modal>
