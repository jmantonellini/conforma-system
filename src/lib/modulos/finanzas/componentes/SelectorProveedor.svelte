<script lang="ts">
	import { SearchSelect } from '#lib/ui/index.ts';
	import type { Option } from '#lib/ui/SearchSelect.svelte';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { getProveedoresFinanzas } from '../compras.remote';
	import ProveedorRapido from './ProveedorRapido.svelte';

	let {
		valor = $bindable(''),
		alCambiar
	}: { valor?: string; alCambiar?: (valor: string) => void } = $props();

	const inicial = Number(valor) || undefined;
	const iniciales = $derived(await getProveedoresFinanzas({ incluir: inicial }));

	let buscadas = $state<Option[] | null>(null);
	let alta = $state<ProveedorRapido>();
	let solicitud = 0;

	const etiqueta = (p: { razon_social: string; cuit: string | null }) =>
		p.cuit ? `${p.razon_social} · ${p.cuit}` : p.razon_social;
	const opcion = (p: (typeof iniciales)[number]) => ({
		value: String(p.id),
		label: etiqueta(p),
		detalle: p.saldo > 0.009 ? `Le debemos ${formatearMoneda(p.saldo, 'ARS')}` : undefined
	});
	const opciones = $derived(buscadas ?? iniciales.map(opcion));

	async function buscar(termino: string) {
		const propia = ++solicitud;
		const resultado = await getProveedoresFinanzas({ busqueda: termino });
		if (propia !== solicitud) return;
		buscadas = resultado.map(opcion);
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
