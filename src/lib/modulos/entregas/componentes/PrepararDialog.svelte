<script lang="ts">
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { intentar } from '#lib/ui/acciones.ts';
	import { Icono, Modal } from '#lib/ui/index.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import type { OrdenEntregaCompleta } from '../consultas.server';
	import { prepararOrden } from '../ordenes.remote';

	let { orden }: { orden: OrdenEntregaCompleta } = $props();
	type Linea = OrdenEntregaCompleta['lineas'][number];

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
	let abierto = $state(false);
	let guardando = $state(false);
	let cantidades = $state<Record<number, string>>({});
	let elegidos = $state<Record<number, string>>({});

	const numero = (texto: string | undefined) => parsearNumeroDecimal(texto ?? '') ?? 0;
	const insumoDe = (linea: Linea) => Number(elegidos[linea.id]) || linea.insumo_id;
	const stockDe = (linea: Linea) =>
		linea.alternativas.find((insumo) => insumo.id === insumoDe(linea))?.stock ?? linea.stock;
	const requerido = $derived.by(() => {
		const totales: Record<number, number> = {};
		for (const linea of orden.lineas) {
			const insumo = insumoDe(linea);
			totales[insumo] = (totales[insumo] ?? 0) + numero(cantidades[linea.id]) * linea.factor;
		}
		return totales;
	});
	const falta = (linea: Linea) => {
		const stock = stockDe(linea);
		return stock !== null && (requerido[insumoDe(linea)] ?? 0) > stock + 1e-9;
	};

	export function abrir() {
		cantidades = Object.fromEntries(orden.lineas.map((l) => [l.id, String(l.cantidad)]));
		elegidos = Object.fromEntries(orden.lineas.map((l) => [l.id, String(l.insumo_id)]));
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando) return;
		await intentar(
			{
				exito: 'Orden preparada',
				error: 'No se pudo preparar la orden',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				await prepararOrden({
					id: orden.id,
					lineas: orden.lineas.map((linea) => ({
						linea_id: linea.id,
						insumo_id: insumoDe(linea),
						cantidad: numero(cantidades[linea.id])
					}))
				});
				abierto = false;
			}
		);
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Preparar {orden.codigo}"
	descripcion="Si falta algo, bajá la cantidad o cambiá el insumo por uno del mismo grupo."
	ancho="lg"
	accion={{
		etiqueta: 'Marcar preparada',
		form: 'preparar-entrega',
		pendiente: guardando,
		deshabilitada: orden.lineas.some(falta)
	}}
>
	<form id="preparar-entrega" class="flex flex-col gap-bloque" onsubmit={guardar}>
		{#if orden.notas}
			<div role="note" class="alert alert-soft alert-warning">
				<Icono nombre="mensaje" />
				<p class="text-sm whitespace-pre-line text-base-content">{orden.notas}</p>
			</div>
		{/if}
		<ul class="divide-y divide-base-300">
			{#each orden.lineas as linea (linea.id)}
				{@const stock = stockDe(linea)}
				<li class="flex flex-wrap items-center gap-grupo py-celda">
					<div class="min-w-48 flex-1">
						{#if linea.alternativas.length}
							<select
								class="select w-full"
								aria-label={`Insumo para ${linea.nombre}`}
								bind:value={elegidos[linea.id]}
							>
								<option value={String(linea.insumo_id)}>{linea.nombre}</option>
								{#each linea.alternativas as insumo (insumo.id)}
									<option value={String(insumo.id)}>
										{insumo.nombre} (hay {formato.format(insumo.stock)})
									</option>
								{/each}
							</select>
						{:else}
							<p>{linea.nombre}</p>
						{/if}
						<p class={['mt-1 text-xs', falta(linea) ? 'font-medium text-error' : 'text-suave']}>
							Pidieron {formato.format(linea.cantidad)}
							{linea.unidad}
							{#if stock !== null}
								· {falta(linea) ? 'solo hay' : 'hay'}
								{formato.format(stock)}
								{linea.unidad_base}
							{/if}
						</p>
					</div>
					<div class="w-28">
						<input
							class={['numero input w-full', falta(linea) && 'input-error']}
							aria-label={`Cantidad preparada de ${linea.nombre}`}
							inputmode="decimal"
							bind:value={cantidades[linea.id]}
						/>
						{#if linea.factor !== 1}
							<p class="secundario mt-1 text-right tabular-nums">
								{textoEquivalencia(numero(cantidades[linea.id]), linea.factor, linea.unidad_base)}
							</p>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	</form>
</Modal>
