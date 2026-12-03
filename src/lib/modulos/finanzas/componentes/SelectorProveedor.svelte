<script lang="ts">
	import { SearchSelect } from '$lib/ui';
	import { getProveedoresFinanzas } from '../compras.remote';
	import ProveedorRapido from './ProveedorRapido.svelte';

	let {
		valor = $bindable(''),
		alCambiar
	}: { valor?: string; alCambiar?: (valor: string) => void } = $props();

	const inicial = Number(valor) || undefined;
	const iniciales = $derived(await getProveedoresFinanzas({ incluir: inicial }));

	let buscadas = $state<{ value: string; label: string }[] | null>(null);
	let alta = $state<ProveedorRapido>();
	let solicitud = 0;

	const etiqueta = (p: { razon_social: string; cuit: string | null }) =>
		p.cuit ? `${p.razon_social} · ${p.cuit}` : p.razon_social;
	const opciones = $derived(
		buscadas ?? iniciales.map((p) => ({ value: String(p.id), label: etiqueta(p) }))
	);

	async function buscar(termino: string) {
		const propia = ++solicitud;
		const resultado = await getProveedoresFinanzas({ busqueda: termino });
		if (propia !== solicitud) return;
		buscadas = resultado.map((p) => ({ value: String(p.id), label: etiqueta(p) }));
	}

	function cambiar(nuevo: string) {
		valor = nuevo;
		alCambiar?.(nuevo);
	}
</script>

<SearchSelect
	id="selector-proveedor"
	label="Proveedor"
	placeholder="Buscar por nombre o CUIT..."
	options={opciones}
	field={{ value: () => valor, set: cambiar }}
	onChange={cambiar}
	onSearch={buscar}
	onCreate={(texto) => alta?.abrir(texto)}
	createLabel="Nuevo proveedor"
/>

<ProveedorRapido
	bind:this={alta}
	alCrear={(proveedor) => {
		buscadas = [
			{ value: String(proveedor.id), label: proveedor.razon_social },
			...(buscadas ?? opciones)
		];
		cambiar(String(proveedor.id));
	}}
/>
