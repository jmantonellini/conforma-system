<script lang="ts">
	import { Modal } from '#lib/ui/index.ts';
	import SearchSelect from '#lib/ui/SearchSelect.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { obtenerContactosCliente } from '#lib/modulos/contactos/contactos.remote.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { cambiarCliente } from '../pedidos.remote';

	let { pedidoId }: { pedidoId: number } = $props();

	let abierto = $state(false);
	let guardando = $state(false);
	let elegido = $state('');
	let opciones = $state<{ value: string; label: string }[]>([]);
	let solicitud = 0;

	async function buscar(search: string) {
		const actual = ++solicitud;
		const resultado = await obtenerContactosCliente({ search: search || undefined, limit: 50 });
		if (actual !== solicitud) return;
		opciones = resultado.data.map((cliente) => ({
			value: String(cliente.id),
			label: cliente.razon_social || [cliente.nombre, cliente.apellido].filter(Boolean).join(' ')
		}));
	}

	export function abrir() {
		elegido = '';
		abierto = true;
		buscar('');
	}

	async function guardar() {
		if (guardando) return;
		guardando = true;
		try {
			await cambiarCliente({ pedido_id: pedidoId, contacto_id: Number(elegido) });
			toast.success('Cliente cambiado');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo cambiar el cliente'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Cambiar cliente"
	descripcion="La deuda del pedido pasa al cliente nuevo, junto con su cotización."
	accion={{
		etiqueta: 'Cambiar',
		onclick: guardar,
		pendiente: guardando,
		deshabilitada: !elegido
	}}
>
	<SearchSelect
		id="cambiar-cliente"
		label="Cliente"
		options={opciones}
		placeholder="Buscar cliente..."
		field={{ value: () => elegido, set: (valor: string) => (elegido = valor) }}
		onSearch={buscar}
	/>
</Modal>
