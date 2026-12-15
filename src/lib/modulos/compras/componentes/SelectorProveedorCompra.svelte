<script lang="ts">
	import { page } from '$app/state';
	import { SearchSelect } from '#lib/ui/index.ts';
	import ProveedorRapido from '#lib/modulos/finanzas/componentes/ProveedorRapido.svelte';
	import { can } from '#lib/utils/permissions.ts';
	import { getProveedoresCompra } from '../compras.remote';

	type Proveedor = Awaited<ReturnType<typeof getProveedoresCompra>>[number];

	let {
		valor = $bindable(''),
		alElegir
	}: { valor?: string; alElegir?: (proveedor: Proveedor | undefined) => void } = $props();

	const inicial = Number(valor) || undefined;
	const iniciales = $derived(await getProveedoresCompra({ incluir: inicial }));
	const puedeCrear = can(page.data.user, page.data.permisos, 'finanzas', 'create');

	let buscados = $state<Proveedor[] | null>(null);
	let alta = $state<ProveedorRapido>();
	let solicitud = 0;

	const lista = $derived(buscados ?? iniciales);
	const opciones = $derived(
		lista.map((p) => ({
			value: String(p.id),
			label: p.cuit ? `${p.razon_social} · ${p.cuit}` : p.razon_social
		}))
	);

	async function buscar(termino: string) {
		const propia = ++solicitud;
		const resultado = await getProveedoresCompra({ busqueda: termino });
		if (propia === solicitud) buscados = resultado;
	}

	function cambiar(nuevo: string) {
		valor = nuevo;
		alElegir?.(lista.find((p) => String(p.id) === nuevo));
	}
</script>

<SearchSelect
	id="orden-proveedor"
	label="Proveedor"
	placeholder="Buscar por nombre o CUIT..."
	options={opciones}
	field={{ value: () => valor, set: cambiar }}
	onChange={cambiar}
	onSearch={buscar}
	onCreate={puedeCrear ? (texto) => alta?.abrir(texto) : undefined}
	createLabel="Nuevo proveedor"
/>

{#if puedeCrear}
	<ProveedorRapido
		bind:this={alta}
		alCrear={async (proveedor) => {
			buscados = await getProveedoresCompra({ incluir: proveedor.id });
			cambiar(String(proveedor.id));
		}}
	/>
{/if}
