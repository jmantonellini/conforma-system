<script lang="ts">
	import { resolve } from '$app/paths';
	import { Can, FormFieldWrapper, Modal, PageLayout, Table } from '$lib/ui';
	import { toast } from '$lib/ui/toast.svelte';
	import { getRegimenes, guardarRegimen } from '$lib/modulos/finanzas/compras.remote';
	import { mensajeError } from '$lib/utils/errores';
	import { formatearMoneda, parsearNumeroDecimal } from '$lib/utils/precios';

	const regimenes = $derived(await getRegimenes());
	type Regimen = (typeof regimenes)[number];

	let editando = $state<Regimen | null>(null);
	let guardando = $state(false);
	let descripcion = $state('');
	let minimo = $state('');
	let inscripto = $state('');
	let noInscripto = $state('');
	let minimoRetencion = $state('');
	let activo = $state(true);

	function editar(regimen: Regimen) {
		editando = regimen;
		descripcion = regimen.descripcion;
		minimo = String(regimen.minimo_no_sujeto);
		inscripto = String(regimen.alicuota_inscripto);
		noInscripto = String(regimen.alicuota_no_inscripto);
		minimoRetencion = String(regimen.minimo_retencion);
		activo = regimen.activo;
	}

	async function guardar() {
		if (!editando || guardando) return;
		guardando = true;
		try {
			await guardarRegimen({
				id: editando.id,
				descripcion,
				minimo_no_sujeto: parsearNumeroDecimal(minimo) ?? 0,
				alicuota_inscripto: parsearNumeroDecimal(inscripto) ?? 0,
				alicuota_no_inscripto: parsearNumeroDecimal(noInscripto) ?? 0,
				minimo_retencion: parsearNumeroDecimal(minimoRetencion) ?? 0,
				activo
			});
			toast.success('Régimen actualizado');
			editando = null;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar'));
		} finally {
			guardando = false;
		}
	}
</script>

<PageLayout>
	<header>
		<a class="link text-sm text-base-content/60 link-hover" href={resolve('/finanzas/proveedores')}>
			← Saldos de proveedores
		</a>
		<h1 class="text-2xl font-semibold tracking-tight">Regímenes de retención de Ganancias</h1>
		<p class="max-w-3xl text-sm text-base-content/60">
			Los valores de la RG 830 que se usan para calcular la retención en cada orden de pago. ARCA
			los actualiza cada tanto: confirmalos con el estudio contable antes de empezar a retener.
		</p>
	</header>

	<section class="seccion p-0! sm:p-0!">
		<Table data={regimenes} emptyMessage="No hay regímenes cargados">
			{#snippet header()}
				<th>Código</th>
				<th>Concepto</th>
				<th class="text-right">Mínimo no sujeto</th>
				<th class="text-right">Inscripto</th>
				<th class="text-right">No inscripto</th>
				<th class="text-right">Mínimo de retención</th>
				<th class="w-0"></th>
			{/snippet}
			{#snippet row(regimen)}
				<td class="font-mono">{regimen.codigo}</td>
				<td>
					{regimen.descripcion}
					{#if !regimen.activo}<span class="badge badge-soft badge-xs">Inactivo</span>{/if}
				</td>
				<td class="numero">{formatearMoneda(regimen.minimo_no_sujeto, 'ARS')}</td>
				<td class="numero">
					{regimen.escala?.length ? 'Escala' : `${regimen.alicuota_inscripto}%`}
				</td>
				<td class="numero">{regimen.alicuota_no_inscripto}%</td>
				<td class="numero">{formatearMoneda(regimen.minimo_retencion, 'ARS')}</td>
				<td>
					<Can modulo="finanzas" accion="edit">
						<button class="btn btn-ghost btn-xs" onclick={() => editar(regimen)}>Editar</button>
					</Can>
				</td>
			{/snippet}
		</Table>
	</section>
</PageLayout>

<Modal
	open={!!editando}
	titulo={`Régimen ${editando?.codigo ?? ''}`}
	alCerrar={() => (editando = null)}
	accion={{ etiqueta: 'Guardar', onclick: guardar, pendiente: guardando }}
>
	<FormFieldWrapper label="Concepto" id="regimen-descripcion">
		<input id="regimen-descripcion" class="input" maxlength="120" bind:value={descripcion} />
	</FormFieldWrapper>
	<div class="grid gap-4 sm:grid-cols-2">
		<FormFieldWrapper label="Mínimo no sujeto (mensual)" id="regimen-minimo">
			<input id="regimen-minimo" class="numero input" inputmode="decimal" bind:value={minimo} />
		</FormFieldWrapper>
		<FormFieldWrapper label="Mínimo de retención" id="regimen-minimo-retencion">
			<input
				id="regimen-minimo-retencion"
				class="numero input"
				inputmode="decimal"
				bind:value={minimoRetencion}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper
			label="Alícuota inscriptos (%)"
			id="regimen-inscripto"
			ayuda={editando?.escala?.length ? 'Este régimen usa la escala del Anexo VIII' : undefined}
		>
			<input
				id="regimen-inscripto"
				class="numero input"
				inputmode="decimal"
				bind:value={inscripto}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper label="Alícuota no inscriptos (%)" id="regimen-no-inscripto">
			<input
				id="regimen-no-inscripto"
				class="numero input"
				inputmode="decimal"
				bind:value={noInscripto}
			/>
		</FormFieldWrapper>
	</div>
	<label class="label gap-2 text-sm">
		<input type="checkbox" class="toggle toggle-sm" bind:checked={activo} />
		Activo
	</label>
</Modal>
