<script lang="ts">
	import { FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { ETIQUETA_TIPO_CONTABLE, TIPOS_CUENTA_CONTABLE } from '../contabilidad';
	import { guardarCuentaContable, type getPlanCuentas } from '../contabilidad.remote';
	import { CATEGORIAS_COMPRA, ETIQUETA_CATEGORIA, type CategoriaCompra } from '../tipos';

	type Cuenta = Awaited<ReturnType<typeof getPlanCuentas>>[number];
	let { plan }: { plan: Cuenta[] } = $props();

	let abierto = $state(false);
	let guardando = $state(false);
	let actual = $state<Cuenta | null>(null);
	let codigo = $state('');
	let nombre = $state('');
	let padre = $state('');
	let tipo = $state<Cuenta['tipo']>('egreso');
	let categoria = $state<CategoriaCompra | ''>('');
	let activa = $state(true);

	const grupos = $derived(plan.filter((c) => !c.imputable && c.id !== actual?.id));
	const grupo = $derived(grupos.find((c) => String(c.id) === padre));

	function siguienteCodigo() {
		const codigos = plan.map((c) => c.codigo);
		if (!codigos.length || !codigos.every((c) => /^\d+$/.test(c))) return '';
		const largo = Math.max(...codigos.map((c) => c.length));
		return String(Math.max(...codigos.map(Number)) + 1).padStart(largo, '0');
	}

	export function abrir(cuenta?: Cuenta) {
		actual = cuenta ?? null;
		codigo = cuenta?.codigo ?? siguienteCodigo();
		nombre = cuenta?.nombre ?? '';
		padre = cuenta?.padre_id ? String(cuenta.padre_id) : '';
		tipo = cuenta?.tipo ?? 'egreso';
		categoria = cuenta?.categoria ?? '';
		activa = cuenta?.activa ?? true;
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			await guardarCuentaContable({
				id: actual?.id,
				codigo,
				nombre,
				tipo: grupo?.tipo ?? tipo,
				padre_id: padre ? Number(padre) : null,
				categoria: categoria || null,
				activa
			});
			toast.success(actual ? 'Cuenta actualizada' : 'Cuenta creada');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar la cuenta'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo={actual ? 'Editar cuenta contable' : 'Nueva cuenta contable'}
	accion={{ etiqueta: 'Guardar', form: 'cuenta-contable-form', pendiente: guardando }}
>
	<form id="cuenta-contable-form" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<div class="grid gap-4 sm:grid-cols-[8rem_1fr]">
			<FormFieldWrapper label="Código" id="contable-codigo" required>
				<input
					id="contable-codigo"
					class="input font-mono"
					required
					maxlength="20"
					bind:value={codigo}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper label="Nombre" id="contable-nombre" required>
				<input id="contable-nombre" class="input" required maxlength="100" bind:value={nombre} />
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper label="Dentro de" id="contable-padre">
			<select
				id="contable-padre"
				class="select"
				disabled={!!actual && !actual.imputable}
				bind:value={padre}
			>
				<option value="">Ningún grupo</option>
				{#each grupos as opcion (opcion.id)}
					<option value={String(opcion.id)}>
						{'\u00a0\u00a0'.repeat(opcion.nivel)}{opcion.nombre}
					</option>
				{/each}
			</select>
		</FormFieldWrapper>
		{#if !grupo}
			<FormFieldWrapper label="Tipo" id="contable-tipo">
				<select id="contable-tipo" class="select" bind:value={tipo}>
					{#each TIPOS_CUENTA_CONTABLE as opcion (opcion)}
						<option value={opcion}>{ETIQUETA_TIPO_CONTABLE[opcion]}</option>
					{/each}
				</select>
			</FormFieldWrapper>
		{/if}
		{#if !actual || actual.imputable}
			<FormFieldWrapper
				label="Categoría de gasto"
				id="contable-categoria"
				ayuda="Las compras con esta cuenta quedan en esa categoría"
			>
				<select id="contable-categoria" class="select" bind:value={categoria}>
					<option value="">No es una cuenta de compras</option>
					{#each CATEGORIAS_COMPRA as opcion (opcion)}
						<option value={opcion}>{ETIQUETA_CATEGORIA[opcion]}</option>
					{/each}
				</select>
			</FormFieldWrapper>
		{/if}
		{#if actual}
			<label class="label gap-2 text-sm">
				<input type="checkbox" class="toggle toggle-sm" bind:checked={activa} />
				Cuenta activa
			</label>
		{/if}
	</form>
</Modal>
