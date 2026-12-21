<script lang="ts">
	import { SearchSelect } from '#lib/ui/index.ts';
	import { getPlanCuentas } from '../contabilidad.remote';

	let {
		id,
		valor = $bindable(null),
		label = 'Cuenta contable',
		alCambiar
	}: {
		id: string;
		valor?: number | null;
		label?: string;
		alCambiar?: (cuenta: number | null) => void;
	} = $props();

	const plan = $derived(await getPlanCuentas());
	const opciones = $derived(
		plan
			.filter((c) => c.imputable && (c.activa || c.id === valor))
			.map((c) => ({ value: String(c.id), label: `${c.nombre} · ${c.codigo}` }))
	);

	function cambiar(nuevo: string) {
		const cuenta = nuevo ? Number(nuevo) : null;
		if (cuenta === valor) return;
		valor = cuenta;
		alCambiar?.(cuenta);
	}
</script>

<SearchSelect
	{id}
	{label}
	placeholder="Buscar por nombre o código..."
	options={opciones}
	field={{ value: () => (valor ? String(valor) : ''), set: cambiar }}
/>
