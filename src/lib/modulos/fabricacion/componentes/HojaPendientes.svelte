<script lang="ts">
	import type { getTrabajosPendientes } from '$lib/modulos/fabricacion/pendientes.remote';
	import { ETIQUETA_PRIORIDAD } from '$lib/modulos/fabricacion/tipos';
	import { ETIQUETA_TIPO_TRABAJO } from '$lib/modulos/ventas/trabajo';
	import { estaVencido } from '$lib/utils/fechas';

	let { filas }: { filas: Awaited<ReturnType<typeof getTrabajosPendientes>> } = $props();

	const hoy = new Date().toLocaleDateString('es-AR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric'
	});
	const ordenes = $derived(filas.filter((fila) => fila.orden).length);
	const pedidos = $derived(filas.filter((fila) => fila.filas && fila.pedido_id).length);
	const fecha = (valor: Date | null) =>
		valor
			? valor.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
			: '';
</script>

<div class="hoja text-black">
	<header class="mb-2 flex items-baseline justify-between">
		<h1 class="text-base font-semibold">
			Trabajos pendientes · <span class="first-letter:uppercase">{hoy}</span>
		</h1>
		<p>
			{pedidos}
			{pedidos === 1 ? 'pedido' : 'pedidos'} · {ordenes}
			OF sin terminar
			{#if filas.length > ordenes}· {filas.length - ordenes} sin OF{/if}
		</p>
	</header>

	<table>
		<thead>
			<tr>
				<th>Pedido</th>
				<th>Cliente</th>
				<th>Fecha</th>
				<th>Entrega</th>
				<th>OF</th>
				<th class="text-center">Cant.</th>
				<th class="w-full">Qué se fabrica</th>
				<th>Estado</th>
				<th>Responsable</th>
				<th>Termina</th>
				<th>Observaciones</th>
			</tr>
		</thead>
		<tbody>
			{#each filas as fila (fila.clave)}
				{@const prioridad = fila.prioridad ? ETIQUETA_PRIORIDAD[fila.prioridad] : null}
				<tr class={[fila.filas && 'inicio']}>
					{#if fila.filas}
						<td rowspan={fila.filas} class="font-medium">{fila.pedido ?? ''}</td>
						<td rowspan={fila.filas}>
							{fila.cliente ?? ''}
							{#if fila.tipo_trabajo && fila.tipo_trabajo !== 'fabricacion'}
								<span class="block italic">{ETIQUETA_TIPO_TRABAJO[fila.tipo_trabajo]}</span>
							{/if}
						</td>
						<td rowspan={fila.filas}>{fecha(fila.fecha)}</td>
						<td
							rowspan={fila.filas}
							class={[estaVencido(fila.entrega) && 'font-semibold text-red-700']}
						>
							{fecha(fila.entrega)}
						</td>
					{/if}
					<td class="font-mono">{fila.orden ?? ''}</td>
					<td class="text-center">
						{fila.cantidad}{#if fila.terminadas}<span class="text-gray-600">
								&nbsp;({fila.terminadas} listos)
							</span>{/if}
					</td>
					<td class="ajustar">
						<span class="font-medium">{fila.que}</span>
						{#if fila.detalle}<span class="text-gray-600"> · {fila.detalle}</span>{/if}
						{#if prioridad}<span class="font-semibold text-red-700">
								· {prioridad.nombre}
							</span>{/if}
					</td>
					<td>
						{#if fila.estado}
							{fila.estado.nombre}
						{:else}
							<span class="font-semibold">Sin OF</span>
						{/if}
					</td>
					<td>{fila.responsable ?? ''}</td>
					<td>{fecha(fila.estimada)}</td>
					<td class="ajustar observaciones">
						<span class="line-clamp-2">{fila.observaciones ?? ''}</span>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	@page {
		size: A4 landscape;
		margin: 8mm;
	}
	.hoja {
		font-size: 7.5pt;
		line-height: 1.2;
	}
	.observaciones {
		min-width: 13rem;
		max-width: 16rem;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th {
		background: #e5e7eb;
		text-align: left;
		font-weight: 600;
		white-space: nowrap;
	}
	th,
	td {
		border: 1px solid #c4c7cc;
		padding: 1px 3px;
		vertical-align: top;
	}
	td {
		white-space: nowrap;
	}
	td.ajustar {
		white-space: normal;
	}
	tr {
		break-inside: avoid;
	}
	tr.inicio td {
		border-top: 1.5px solid #6b7280;
	}
</style>
