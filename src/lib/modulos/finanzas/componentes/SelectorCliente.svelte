<script lang="ts">
	import { untrack } from 'svelte';
	import { SearchSelect } from '#lib/ui/index.ts';
	import type { Option } from '#lib/ui/SearchSelect.svelte';
	import { getClientes } from '../cobranzas.remote';

	let { id, valor, alCambiar }: { id: string; valor: string; alCambiar: (valor: string) => void } =
		$props();

	const inicial = untrack(() => Number(valor) || undefined);
	const iniciales = $derived(await getClientes({ incluir: inicial }));

	let buscadas = $state<Option[] | null>(null);
	let solicitud = 0;

	const opcion = (c: (typeof iniciales)[number]) => ({
		value: String(c.id),
		label: c.cuit ? `${c.razon_social} · ${c.cuit}` : c.razon_social,
		detalle: c.con_saldo ? 'Con saldo pendiente' : undefined
	});

	async function buscar(termino: string) {
		const propia = ++solicitud;
		const resultado = await getClientes({ busqueda: termino });
		if (propia === solicitud) buscadas = resultado.map(opcion);
	}
</script>

<SearchSelect
	{id}
	label="Cliente"
	placeholder="Buscar cliente..."
	options={buscadas ?? iniciales.map(opcion)}
	field={{ value: () => valor, set: alCambiar }}
	onChange={alCambiar}
	onSearch={buscar}
/>
