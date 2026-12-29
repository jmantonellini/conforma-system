<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { Modal, FormSelect } from '#lib/ui/index.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { getPedidosVinculables, vincularFacturaPedido } from '../facturas.remote';

	let { facturaId }: { facturaId: number } = $props();

	let abierto = $state(false);
	const envio = new Envio();
	let elegido = $state('');
	const pedidos = $derived(abierto ? await getPedidosVinculables(facturaId) : []);

	export function abrir() {
		elegido = '';
		abierto = true;
	}

	async function guardar() {
		await envio.intentar(
			{ exito: 'Factura vinculada al pedido', error: 'No se pudo vincular la factura' },
			async () => {
				await vincularFacturaPedido({ factura_id: facturaId, pedido_id: Number(elegido) });
				abierto = false;
			}
		);
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Vincular a pedido"
	descripcion="La factura pasa a ser parte del pedido: la deuda se cuenta una sola vez, en el pedido."
	accion={{
		etiqueta: 'Vincular',
		onclick: guardar,
		pendiente: envio.activo,
		deshabilitada: !elegido
	}}
>
	<FormSelect label="Pedido del cliente" asterisco class="w-full" bind:value={elegido}>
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
	</FormSelect>
</Modal>
