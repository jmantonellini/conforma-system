<script lang="ts">
	import Modal from './Modal.svelte';
	import { confirmacion } from '#lib/ui/confirmar.svelte.ts';
</script>

<Modal
	open={confirmacion.pedido !== null}
	ancho="sm"
	titulo={confirmacion.pedido?.titulo ?? 'Confirmar'}
	alCerrar={() => confirmacion.responder(false)}
	accion={{
		etiqueta: confirmacion.pedido?.accion ?? 'Confirmar',
		peligro: confirmacion.pedido?.peligro,
		onclick: () => confirmacion.responder(true)
	}}
>
	<p class="text-sm text-fuerte">{confirmacion.pedido?.mensaje}</p>
</Modal>
