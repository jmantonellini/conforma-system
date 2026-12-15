<script lang="ts">
	import {
		MARGEN_SUGERIDO,
		insumosDuplicados,
		repartirVenta,
		resumirMargen,
		ventaParaMargen,
		ventaParaNeto
	} from '#lib/modulos/cotizaciones/margen.ts';
	import type { LineaEdicion } from '#lib/modulos/cotizaciones/tipos.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { SIMBOLO_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import {
		MARGEN_MAX_PORCENTAJE,
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal
	} from '#lib/utils/precios.ts';

	type Props = {
		lineas: LineaEdicion[];
		neto: number;
		descuento: number;
		moneda: Moneda;
		bloqueada: boolean;
		onCambiar: (lineas: LineaEdicion[]) => void;
		onAgregarTrabajo: (precio: number) => void;
	};

	let { lineas, neto, descuento, moneda, bloqueada, onCambiar, onAgregarTrabajo }: Props = $props();

	let margenBorrador = $state<string | null>(null);
	let precioBorrador = $state<string | null>(null);
	let limitada = false;

	const resumen = $derived(resumirMargen(lineas, neto));
	const duplicados = $derived(insumosDuplicados(lineas));
	const editable = $derived(!bloqueada && resumen.ajustable);
	const faltaTrabajo = $derived(!resumen.hayVisibles && resumen.costo > 0);

	function repartir(venta: number) {
		const resultado = repartirVenta(lineas, venta);
		limitada = resultado.limitada;
		onCambiar(resultado.lineas);
	}

	function cambiarMargen(texto: string) {
		margenBorrador = texto;
		const margen = parsearNumeroDecimal(texto);
		if (margen === null || margen < 0 || margen > MARGEN_MAX_PORCENTAJE) return;
		repartir(ventaParaMargen(resumen.costo, margen, descuento));
	}

	function cambiarPrecio(texto: string) {
		precioBorrador = texto;
		const precio = parsearNumeroDecimal(texto);
		if (precio === null || precio < 0) return;
		repartir(ventaParaNeto(lineas, precio, descuento));
	}

	function terminar() {
		margenBorrador = null;
		precioBorrador = null;
		if (limitada) toast.info('Hay líneas que no pueden bajar más: ajustamos hasta donde se pudo.');
		limitada = false;
	}

	function quitarDuplicados() {
		onCambiar(
			lineas.filter(
				(linea) =>
					linea.bloqueo ||
					linea.tipo !== 'insumo' ||
					linea.visible_cliente ||
					!duplicados.has(Number(linea.insumo_id))
			)
		);
	}
</script>

<div class="flex flex-col gap-3 rounded-box border border-base-300 bg-base-200/40 p-3">
	{#if duplicados.size}
		<div class="alert alert-soft text-sm alert-warning">
			<span>
				{duplicados.size === 1
					? 'Hay 1 insumo cargado dentro de un trabajo y también como línea separada: su costo se suma dos veces.'
					: `Hay ${duplicados.size} insumos cargados dentro de un trabajo y también como líneas separadas: su costo se suma dos veces.`}
			</span>
			<button type="button" class="btn btn-sm" disabled={bloqueada} onclick={quitarDuplicados}>
				{duplicados.size === 1 ? 'Quitar la línea separada' : 'Quitar las líneas separadas'}
			</button>
		</div>
	{/if}

	{#if faltaTrabajo}
		<div class="alert alert-soft text-sm alert-info">
			<span>
				Los insumos internos no se le cobran al cliente. Agregá el trabajo que va a ver, con el
				precio ya calculado con {MARGEN_SUGERIDO}% de margen.
			</span>
			<button
				type="button"
				class="btn btn-sm"
				disabled={bloqueada}
				onclick={() => onAgregarTrabajo(ventaParaMargen(resumen.costo, MARGEN_SUGERIDO, descuento))}
			>
				Agregar trabajo
			</button>
		</div>
	{/if}

	<div class="flex flex-wrap items-end gap-x-6 gap-y-3">
		<div class="flex flex-col gap-1 text-sm">
			<span class="text-xs text-suave">Costo</span>
			<span class="flex h-8 items-center font-semibold tabular-nums">
				{resumen.costo > 0 ? formatearMoneda(resumen.costo, moneda) : 'Sin costo cargado'}
			</span>
		</div>
		<label class="flex flex-col gap-1 text-xs text-suave">
			Margen
			<span class="input w-28 text-base-content input-sm">
				<input
					class="text-right"
					type="text"
					inputmode="decimal"
					aria-label="Margen total"
					placeholder="—"
					disabled={!editable || resumen.costo <= 0}
					value={margenBorrador ??
						(resumen.margen === null ? '' : formatearDosDecimales(resumen.margen))}
					oninput={(event) => cambiarMargen(event.currentTarget.value)}
					onblur={terminar}
				/>
				<span>%</span>
			</span>
		</label>
		<label class="flex flex-col gap-1 text-xs text-suave">
			Precio sin IVA
			<span class="input w-36 text-base-content input-sm">
				<span>{SIMBOLO_MONEDA[moneda]}</span>
				<input
					class="text-right"
					type="text"
					inputmode="decimal"
					aria-label="Precio sin IVA"
					disabled={!editable}
					value={precioBorrador ?? formatearDosDecimales(neto)}
					oninput={(event) => cambiarPrecio(event.currentTarget.value)}
					onblur={terminar}
				/>
			</span>
		</label>
		{#if resumen.costo > 0 && resumen.hayVisibles}
			<div class="flex flex-col gap-1 text-sm sm:ml-auto sm:text-right">
				<span class="text-xs text-suave">{resumen.ganancia < 0 ? 'Pérdida' : 'Ganancia'}</span>
				<span
					class={[
						'flex h-8 items-center font-semibold tabular-nums sm:justify-end',
						resumen.ganancia < 0 ? 'text-error' : 'text-success'
					]}
				>
					{formatearMoneda(Math.abs(resumen.ganancia), moneda)}
				</span>
			</div>
		{/if}
	</div>

	{#if resumen.faltante > 0}
		<p class="text-sm text-error">
			El precio no cubre el costo: faltan {formatearMoneda(resumen.faltante, moneda)}.
		</p>
	{/if}
	{#if resumen.sinCosto}
		<p class="secundario">
			El margen no cuenta {resumen.sinCosto === 1
				? '1 línea sin costo cargado'
				: `${resumen.sinCosto} líneas sin costo cargado`} ({formatearMoneda(
				resumen.ventaOtras,
				moneda
			)}).
		</p>
	{:else if resumen.costo > 0 && resumen.hayVisibles}
		<p class="secundario">
			El margen es la parte del precio que queda como ganancia. Cambiá el margen o el precio y el
			otro se calcula solo.
		</p>
	{/if}
</div>
