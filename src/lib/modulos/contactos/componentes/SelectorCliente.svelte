<script lang="ts">
	import SearchSelect from '#lib/ui/SearchSelect.svelte';
	import { obtenerContactosCliente } from '../contactos.remote';

	let {
		id,
		label = 'Cliente',
		value = $bindable(''),
		actual
	}: {
		id: string;
		label?: string;
		value?: string;
		actual?: { id: number; nombre: string } | null;
	} = $props();

	let resultados = $state<{ value: string; label: string }[]>();
	let solicitud = 0;

	const opciones = $derived(
		resultados ?? (actual ? [{ value: String(actual.id), label: actual.nombre }] : [])
	);

	async function buscar(search: string) {
		const propia = ++solicitud;
		const { data } = await obtenerContactosCliente({ search: search || undefined, limit: 50 });
		if (propia !== solicitud) return;
		resultados = data.map((cliente) => ({
			value: String(cliente.id),
			label: cliente.razon_social || [cliente.nombre, cliente.apellido].filter(Boolean).join(' ')
		}));
	}
</script>

<SearchSelect
	{id}
	{label}
	options={opciones}
	placeholder="Buscar cliente..."
	allowClear={false}
	field={{ value: () => value, set: (elegido: string) => (value = elegido) }}
	onSearch={buscar}
/>
