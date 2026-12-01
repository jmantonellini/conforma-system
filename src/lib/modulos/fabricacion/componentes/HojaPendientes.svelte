<script lang="ts">
	import type { getTrabajosPendientes } from '$lib/modulos/fabricacion/pendientes.remote';
	import { ETIQUETA_PRIORIDAD, PRIORIDAD_FABRICACION } from '$lib/modulos/fabricacion/tipos';
	import { ETIQUETA_TIPO_TRABAJO } from '$lib/modulos/ventas/trabajo';
	import { EstadoBadge } from '$lib/ui';
	import { diasHasta } from '$lib/utils/fechas';

	type Fila = Awaited<ReturnType<typeof getTrabajosPendientes>>[number];

	let { filas }: { filas: Fila[] } = $props();

	const ordenes = $derived(filas.filter((fila) => fila.orden));
	const sinOrden = $derived(filas.filter((fila) => !fila.orden));
	const criticas = $derived(
		ordenes.filter((fila) => fila.prioridad === PRIORIDAD_FABRICACION.CRITICA).length
	);
	const urgentes = $derived(
		ordenes.filter((fila) => fila.prioridad === PRIORIDAD_FABRICACION.URGENTE).length
	);
	const vencidas = $derived(
		filas.filter((fila) => fila.entrega && diasHasta(fila.entrega) < 0).length
	);
	const hoy = new Date().toLocaleDateString('es-AR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric'
	});

	const fecha = (valor: Date) =>
		valor.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });

	function plazo(valor: Date | null) {
		if (!valor) return null;
		const dias = diasHasta(valor);
		if (dias < 0) return { texto: `vencida hace ${-dias} d`, clase: 'text-error font-semibold' };
		if (dias === 0) return { texto: 'hoy', clase: 'text-error font-semibold' };
		if (dias === 1) return { texto: 'mañana', clase: 'text-warning font-semibold' };
		if (dias <= 7) return { texto: `en ${dias} días`, clase: 'text-warning' };
		return { texto: `en ${dias} días`, clase: 'text-base-content/50' };
	}

	const tinte = (prioridad: number) =>
		prioridad === PRIORIDAD_FABRICACION.CRITICA
			? 'bg-error/8'
			: prioridad === PRIORIDAD_FABRICACION.URGENTE
				? 'bg-warning/10'
				: '';
</script>

{#snippet entrega(valor: Date | null)}
	{@const aviso = plazo(valor)}
	{#if valor && aviso}
		<span class="font-semibold tabular-nums">{fecha(valor)}</span>
		<span class={['text-[0.9em]', aviso.clase]}>· {aviso.texto}</span>
	{:else}
		<span class="text-base-content/40">Sin fecha</span>
	{/if}
{/snippet}

{#snippet producto(fila: Fila)}
	<span class="font-medium">{fila.que}</span>
	{#if fila.detalle}<span class="text-base-content/50"> · {fila.detalle}</span>{/if}
{/snippet}

{#snippet pedido(fila: Fila)}
	<span class="font-mono text-base-content/60">{fila.pedido ?? ''}</span>
	{fila.cliente ?? ''}
	{#if fila.tipo_trabajo && fila.tipo_trabajo !== 'fabricacion'}
		<span class="badge badge-soft badge-xs badge-info">
			{ETIQUETA_TIPO_TRABAJO[fila.tipo_trabajo]}
		</span>
	{/if}
{/snippet}

<div class="hoja flex flex-col gap-1.5 text-base-content [print-color-adjust:exact]">
	<header class="flex items-center justify-between gap-4 border-b border-base-300 pb-1">
		<h1 class="text-base font-semibold tracking-tight">
			Trabajos pendientes
			<span
				class="ml-1 inline-block text-sm font-normal text-base-content/60 first-letter:uppercase"
			>
				{hoy}
			</span>
		</h1>
		<div class="flex flex-wrap items-center justify-end gap-1.5">
			<span class="badge badge-sm">{ordenes.length} OF sin terminar</span>
			{#if criticas}
				<span class="badge badge-sm badge-error">
					{criticas}
					{criticas === 1 ? 'crítica' : 'críticas'}
				</span>
			{/if}
			{#if urgentes}
				<span class="badge badge-sm badge-warning">
					{urgentes}
					{urgentes === 1 ? 'urgente' : 'urgentes'}
				</span>
			{/if}
			{#if vencidas}
				<span class="badge badge-soft badge-sm badge-error">
					{vencidas}
					{vencidas === 1 ? 'vencida' : 'vencidas'}
				</span>
			{/if}
		</div>
	</header>

	<table class="table table-xs">
		<thead>
			<tr>
				<th class="w-px text-right">#</th>
				<th class="w-px">Prioridad</th>
				<th class="w-px">Entrega</th>
				<th class="w-px">OF</th>
				<th>Qué se fabrica</th>
				<th class="w-px text-center">Cant.</th>
				<th>Pedido</th>
				<th class="w-px">Estado</th>
				<th class="w-px">Responsable</th>
				<th>Observaciones</th>
			</tr>
		</thead>
		<tbody>
			{#each ordenes as fila, indice (fila.clave)}
				<tr class={tinte(fila.prioridad)}>
					<td class="text-right text-base-content/40 tabular-nums">{indice + 1}</td>
					<td>
						{#if fila.prioridad}
							<span
								class={[
									'badge badge-xs font-semibold',
									fila.prioridad === PRIORIDAD_FABRICACION.CRITICA ? 'badge-error' : 'badge-warning'
								]}
							>
								{ETIQUETA_PRIORIDAD[fila.prioridad].nombre}
							</span>
						{/if}
					</td>
					<td class="whitespace-nowrap">{@render entrega(fila.entrega)}</td>
					<td class="font-mono whitespace-nowrap text-base-content/60">OF-{fila.orden}</td>
					<td><div class="max-w-[24rem] truncate">{@render producto(fila)}</div></td>
					<td class="text-center whitespace-nowrap tabular-nums">
						{#if fila.terminadas}{fila.terminadas}/{/if}{fila.cantidad}
					</td>
					<td><div class="max-w-[15rem] truncate">{@render pedido(fila)}</div></td>
					<td><EstadoBadge class="badge-xs whitespace-nowrap" estado={fila.estado} /></td>
					<td class="whitespace-nowrap">{fila.responsable ?? ''}</td>
					<td class="text-base-content/70">
						<div class="max-w-[14rem] truncate">{fila.observaciones ?? ''}</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>

	{#if sinOrden.length}
		<section class="flex break-inside-avoid flex-col gap-1">
			<h2 class="font-semibold">
				Pedidos sin OF todavía
				<span class="font-normal text-base-content/50">· {sinOrden.length}</span>
			</h2>
			<table class="table table-xs">
				<thead>
					<tr>
						<th class="w-px">Entrega</th>
						<th>Qué se fabrica</th>
						<th class="w-px text-center">Cant.</th>
						<th>Pedido</th>
					</tr>
				</thead>
				<tbody>
					{#each sinOrden as fila (fila.clave)}
						<tr>
							<td class="whitespace-nowrap">{@render entrega(fila.entrega)}</td>
							<td>{@render producto(fila)}</td>
							<td class="text-center tabular-nums">{fila.cantidad}</td>
							<td>{@render pedido(fila)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</div>

<style>
	@page {
		size: A4 landscape;
		margin: 7mm;
	}
	.hoja {
		font-size: 8pt;
	}
	.hoja :global(.table) {
		font-size: 8pt;
	}
	.hoja :global(.table :where(th, td)) {
		padding: 0 5px;
		font-size: 7.5pt;
		line-height: 1.25;
		vertical-align: middle;
	}
	.hoja :global(.table .badge) {
		height: auto;
		padding-block: 0;
		line-height: 1.35;
	}
	.hoja :global(tr) {
		break-inside: avoid;
	}
</style>
