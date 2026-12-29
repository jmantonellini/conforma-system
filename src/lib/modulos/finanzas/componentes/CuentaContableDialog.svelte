<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { Modal, FormTexto, FormSelect } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { ETIQUETA_TIPO_CONTABLE, TIPOS_CUENTA_CONTABLE } from '../contabilidad';
	import { guardarCuentaContable, type getPlanCuentas } from '../contabilidad.remote';
	import { CATEGORIAS_COMPRA, ETIQUETA_CATEGORIA } from '../tipos';

	type Cuenta = Awaited<ReturnType<typeof getPlanCuentas>>[number];
	let { plan }: { plan: Cuenta[] } = $props();

	let abierto = $state(false);
	const envio = new Envio();
	let actual = $state<Cuenta | null>(null);
	let datos = $state(inicial());

	const grupos = $derived(plan.filter((c) => !c.imputable && c.id !== actual?.id));
	const grupo = $derived(grupos.find((c) => String(c.id) === datos.padre));

	function siguienteCodigo() {
		const codigos = plan.map((c) => c.codigo);
		if (!codigos.length || !codigos.every((c) => /^\d+$/.test(c))) return '';
		const largo = Math.max(...codigos.map((c) => c.length));
		return String(Math.max(...codigos.map(Number)) + 1).padStart(largo, '0');
	}

	function inicial(cuenta?: Cuenta) {
		return {
			codigo: cuenta?.codigo ?? siguienteCodigo(),
			nombre: cuenta?.nombre ?? '',
			padre: cuenta?.padre_id ? String(cuenta.padre_id) : '',
			tipo: cuenta?.tipo ?? 'egreso',
			categoria: cuenta?.categoria ?? ('' as const),
			activa: cuenta?.activa ?? true
		};
	}

	export function abrir(cuenta?: Cuenta) {
		actual = cuenta ?? null;
		datos = inicial(cuenta);
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		await envio.intentar({ error: 'No se pudo guardar la cuenta' }, async () => {
			await guardarCuentaContable({
				id: actual?.id,
				codigo: datos.codigo,
				nombre: datos.nombre,
				tipo: grupo?.tipo ?? datos.tipo,
				padre_id: datos.padre ? Number(datos.padre) : null,
				categoria: datos.categoria || null,
				activa: datos.activa
			});
			toast.success(actual ? 'Cuenta actualizada' : 'Cuenta creada');
			abierto = false;
		});
	}
</script>

<Modal
	bind:open={abierto}
	titulo={actual ? 'Editar cuenta contable' : 'Nueva cuenta contable'}
	accion={{ etiqueta: 'Guardar', form: 'cuenta-contable-form', pendiente: envio.activo }}
>
	<form id="cuenta-contable-form" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<div class="grid gap-4 sm:grid-cols-[8rem_1fr]">
			<FormTexto
				label="Código"
				required
				class="font-mono"
				maxlength={20}
				bind:value={datos.codigo}
			/>
			<FormTexto label="Nombre" required maxlength={100} bind:value={datos.nombre} />
		</div>
		<FormSelect
			label="Dentro de"
			disabled={!!actual && !actual.imputable}
			bind:value={datos.padre}
			vacia="Ningún grupo"
		>
			{#each grupos as opcion (opcion.id)}
				<option value={String(opcion.id)}>
					{'\u00a0\u00a0'.repeat(opcion.nivel)}{opcion.nombre}
				</option>
			{/each}
		</FormSelect>
		{#if !grupo}
			<FormSelect
				label="Tipo"
				bind:value={datos.tipo}
				opciones={TIPOS_CUENTA_CONTABLE}
				etiquetas={ETIQUETA_TIPO_CONTABLE}
			/>
		{/if}
		{#if !actual || actual.imputable}
			<FormSelect
				label="Categoría de gasto"
				ayuda="Las compras con esta cuenta quedan en esa categoría"
				bind:value={datos.categoria}
				vacia="No es una cuenta de compras"
				opciones={CATEGORIAS_COMPRA}
				etiquetas={ETIQUETA_CATEGORIA}
			/>
		{/if}
		{#if actual}
			<label class="label gap-2 text-sm">
				<input type="checkbox" class="toggle toggle-sm" bind:checked={datos.activa} />
				Cuenta activa
			</label>
		{/if}
	</form>
</Modal>
