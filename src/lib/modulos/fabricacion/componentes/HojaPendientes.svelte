<script lang="ts">
	import type { getTrabajosPendientes } from '$lib/modulos/fabricacion/pendientes.remote';
	import { ETIQUETA_PRIORIDAD, PRIORIDAD_FABRICACION } from '$lib/modulos/fabricacion/tipos';
	import { ETIQUETA_TIPO_TRABAJO } from '$lib/modulos/ventas/trabajo';
	import { claseStatus } from '$lib/ui/colores';
	import { diasHasta } from '$lib/utils/fechas';

	type Fila = Awaited<ReturnType<typeof getTrabajosPendientes>>[number];

	const MAXIMO_ORDENES = 30;

	let { filas }: { filas: Fila[] } = $props();

	const todas = $derived(filas.filter((fila) => fila.orden));
	const ordenes = $derived(todas.slice(0, MAXIMO_ORDENES));
	const sinOrden = $derived(filas.filter((fila) => !fila.orden));
	const criticas = $derived(
		todas.filter((fila) => fila.prioridad === PRIORIDAD_FABRICACION.CRITICA).length
	);
	const urgentes = $derived(
		todas.filter((fila) => fila.prioridad === PRIORIDAD_FABRICACION.URGENTE).length
	);
	const vencidas = $derived(
		todas.filter((fila) => fila.entrega && diasHasta(fila.entrega) < 0).length
	);
	const estados = $derived([
		...new Map(
			ordenes.flatMap((fila) => (fila.estado ? [[fila.estado.nombre, fila.estado] as const] : []))
		).values()
	]);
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

<div
	class="hoja flex flex-col gap-2 text-base-content [print-color-adjust:exact] print:min-h-[194mm]"
>
	<header class="flex flex-col gap-1 border-b border-base-300 pb-1.5">
		<div class="flex items-center justify-between gap-4">
			<h1 class="text-base font-semibold tracking-tight">
				Trabajos pendientes
				<span
					class="ml-1 inline-block text-sm font-normal text-base-content/60 first-letter:uppercase"
				>
					{hoy}
				</span>
			</h1>
			<div class="flex flex-wrap items-center justify-end gap-1.5">
				<span class="badge badge-sm">{todas.length} OF sin terminar</span>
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
		</div>
		{#if estados.length}
			<div class="flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-base-content/70">
				<span class="text-base-content/50">Estado:</span>
				{#each estados as estado (estado.nombre)}
					<span class="inline-flex items-center gap-1">
						<span class={['status status-md', claseStatus(estado.color)]}></span>
						{estado.nombre}
					</span>
				{/each}
			</div>
		{/if}
	</header>

	<table class={['table table-xs', ordenes.length >= 20 && 'flex-1']}>
		<thead>
			<tr>
				<th class="w-px text-right">#</th>
				<th class="w-px">Prioridad</th>
				<th class="w-px">Entrega</th>
				<th>Pedido</th>
				<th class="w-px">OF</th>
				<th>Qué se fabrica</th>
				<th class="w-px text-center">Cant.</th>
				<th class="w-px text-center">Estado</th>
				<th class="w-px">Responsable</th>
				<th class="observaciones">Observaciones</th>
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
					<td><div class="max-w-[13rem] truncate">{@render pedido(fila)}</div></td>
					<td class="font-mono whitespace-nowrap text-base-content/60">OF-{fila.orden}</td>
					<td><div class="max-w-[21rem] truncate">{@render producto(fila)}</div></td>
					<td class="text-center whitespace-nowrap tabular-nums">
						{#if fila.terminadas}{fila.terminadas}/{/if}{fila.cantidad}
					</td>
					<td>
						<span
							class={['status status-md', claseStatus(fila.estado?.color)]}
							title={fila.estado?.nombre}
						></span>
					</td>
					<td class="whitespace-nowrap">{fila.responsable ?? ''}</td>
					<td class="observaciones">
						<div class="max-w-[14rem] truncate">
							{#if fila.pausa}<span class="text-error">Pausado: {fila.pausa}</span>{/if}
							{#if fila.pausa && fila.observaciones}<span class="text-base-content/40">
									·
								</span>{/if}
							{#if fila.observaciones}<span class="text-base-content/60">
									{fila.observaciones}
								</span>{/if}
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>

	{#if todas.length > ordenes.length}
		<p class="text-base-content/60">
			Y {todas.length - ordenes.length} OF más sin terminar que no entran en la hoja.
		</p>
	{/if}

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
						<th>Pedido</th>
						<th>Qué se fabrica</th>
						<th class="w-px text-center">Cant.</th>
						<th class="observaciones">Observaciones</th>
					</tr>
				</thead>
				<tbody>
					{#each sinOrden as fila (fila.clave)}
						<tr>
							<td class="whitespace-nowrap">{@render entrega(fila.entrega)}</td>
							<td><div class="max-w-[16rem] truncate">{@render pedido(fila)}</div></td>
							<td><div class="max-w-[28rem] truncate">{@render producto(fila)}</div></td>
							<td class="text-center tabular-nums">{fila.cantidad}</td>
							<td class="observaciones"></td>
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
		padding: 2px 6px;
		font-size: 8pt;
		line-height: 1.3;
		vertical-align: middle;
	}
	.hoja :global(.table .badge) {
		height: auto;
		padding-block: 0;
		line-height: 1.35;
	}
	.hoja :global(.observaciones) {
		width: 22%;
		border-left: 1px solid var(--color-base-300);
	}
	.hoja :global(tr) {
		break-inside: avoid;
	}
</style>
