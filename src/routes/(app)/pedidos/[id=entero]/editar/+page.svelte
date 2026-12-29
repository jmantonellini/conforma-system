<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		EncabezadoPagina,
		FormFecha,
		FormTexto,
		FormFieldWrapper,
		PageLayout,
		Seccion
	} from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { deRuta } from '#lib/ui/de-ruta.svelte.ts';
	import LineasConceptosEditor from '#lib/modulos/cotizaciones/componentes/LineasConceptosEditor.svelte';
	import { sumarLineas, type LineaEdicion } from '#lib/modulos/cotizaciones/tipos.ts';
	import { editarPedido, getPedidoParaEditar } from '#lib/modulos/pedidos/pedidos.remote.ts';
	import { getDatosCreacionPedido } from '#lib/modulos/pedidos/pedidos-consultas.remote.ts';
	import { catalogoLineas, lineaParaGuardar } from '#lib/modulos/pedidos/catalogo-lineas.svelte.ts';
	import { NOMBRE_MONEDA, SIMBOLO_MONEDA, factorDesdeUsd } from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	const id = deRuta('/(app)/pedidos/[id=entero]/editar', ({ id }) => id)();
	const [edicion, datosCatalogo] = await Promise.all([
		getPedidoParaEditar(id),
		getDatosCreacionPedido({})
	]);
	const catalogo = catalogoLineas(datosCatalogo);
	const { pedido } = edicion;
	const moneda = pedido.moneda;
	const factor = factorDesdeUsd(pedido);

	const fechaInput = (fecha: Date | string | null) =>
		fecha ? new Date(fecha).toISOString().slice(0, 10) : '';

	const lineasIniciales: LineaEdicion[] = [
		...edicion.lineas.map((linea, indice): LineaEdicion => {
			const precioLista = linea.precio_lista_unitario ?? 0;
			const precio = linea.precio_unitario ?? 0;
			return {
				idx: indice + 1,
				ref: `linea:${linea.id}`,
				bloqueo: linea.bloqueo,
				tipo: linea.es_personalizado || !linea.producto_id ? 'concepto' : 'producto',
				visible_cliente: precio > 0 || precioLista === 0,
				producto_id: linea.producto_id ? String(linea.producto_id) : '',
				insumo_id: undefined,
				insumos_snapshot: linea.insumos_snapshot ?? [],
				unidad: '',
				descripcion: linea.descripcion_personalizada ?? linea.producto_nombre ?? '',
				cantidad: linea.cantidad,
				precio_unitario: precio || precioLista,
				precio_lista_unitario: precioLista || precio,
				precio_minimo_unitario: 0,
				costo_materiales: linea.costo_materiales ?? 0
			};
		}),
		...edicion.insumosAdicionales.map((insumo, indice): LineaEdicion => ({
			idx: edicion.lineas.length + indice + 1,
			ref: `insumo:${insumo.id}`,
			bloqueo: null,
			tipo: 'insumo',
			visible_cliente: (insumo.precio_unitario ?? 0) > 0,
			producto_id: '',
			insumo_id: insumo.insumo_id,
			insumos_snapshot: [],
			unidad: insumo.unidad,
			descripcion: insumo.nombre,
			cantidad: insumo.cantidad,
			precio_unitario: insumo.precio_lista_unitario ?? 0,
			precio_lista_unitario: insumo.precio_lista_unitario ?? 0,
			precio_minimo_unitario: 0,
			costo_materiales: insumo.costo_unitario ?? 0
		}))
	];

	let lineas = $state(lineasIniciales);

	const totalOriginal = pedido.total ?? 0;
	let totalManual = $state(totalOriginal !== sumarLineas(lineasIniciales));
	let totalTexto = $state(formatearDosDecimales(totalOriginal));
	let anticipoTexto = $state(formatearDosDecimales(pedido.anticipo ?? 0));
	let entrega = $state(fechaInput(pedido.fecha_entrega_prometida));
	let observaciones = $state(pedido.observaciones ?? '');
	let guardando = $state(false);

	const suma = $derived(sumarLineas(lineas));
	const total = $derived(totalManual ? parsearNumeroDecimal(totalTexto) : suma);
	const anticipo = $derived(parsearNumeroDecimal(anticipoTexto) ?? 0);
	const fijas = $derived(lineas.filter((linea) => linea.bloqueo).length);

	function usarSuma() {
		totalManual = false;
		totalTexto = formatearDosDecimales(suma);
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando || total === null) return;
		await intentar(
			{ error: 'No se pudo guardar el pedido', pendiente: (activo) => (guardando = activo) },
			async () => {
				await editarPedido({
					pedido_id: pedido.id,
					precio_total: redondearPrecio(total),
					anticipo: redondearPrecio(anticipo),
					fecha_entrega_prometida: entrega || null,
					observaciones: observaciones.trim() || null,
					lineas: lineas.map((linea) => ({ ref: linea.ref, ...lineaParaGuardar(linea) }))
				});
				toast.success('Pedido actualizado');
				await goto(resolve(`pedidos/${pedido.id}`));
			}
		);
	}
</script>

<PageLayout>
	<form class="flex flex-col gap-pagina" onsubmit={guardar}>
		<EncabezadoPagina
			titulo="Editar pedido {pedido.numero_pedido}"
			descripcion="{pedido.cliente?.razon_social ?? 'Sin cliente'} · {NOMBRE_MONEDA[
				moneda
			]} ({moneda})"
			volver={{ href: `/pedidos/${pedido.id}`, etiqueta: `Pedido ${pedido.numero_pedido}` }}
		/>

		{#if fijas}
			<div role="alert" class="alert alert-soft alert-info">
				<span>
					{fijas === 1 ? 'Una línea ya está' : `${fijas} líneas ya están`} en producción o con stock reservado:
					podés cambiar su precio y descripción, pero no el producto ni la cantidad.
				</span>
			</div>
		{/if}

		<LineasConceptosEditor
			documento="pedidos"
			bind:lineas
			{...catalogo}
			bloqueada={guardando}
			{moneda}
			{factor}
		/>

		<Seccion titulo="Datos del pedido">
			<div class="grid gap-4 md:grid-cols-3">
				<FormFieldWrapper
					id="total"
					label={`Total del pedido (${SIMBOLO_MONEDA[moneda]})`}
					ayuda={`Suma de líneas: ${formatearMoneda(suma, moneda)}`}
				>
					<div class="join w-full">
						<input
							id="total"
							class={['input join-item w-full text-right', total === null && 'input-error']}
							inputmode="decimal"
							value={totalManual ? totalTexto : formatearDosDecimales(suma)}
							oninput={(event) => {
								totalManual = true;
								totalTexto = event.currentTarget.value;
							}}
						/>
						{#if totalManual && total !== suma}
							<button type="button" class="btn join-item" onclick={usarSuma}>Usar suma</button>
						{/if}
					</div>
				</FormFieldWrapper>
				<FormTexto
					id="anticipo"
					label={`Anticipo (${SIMBOLO_MONEDA[moneda]})`}
					class="text-right"
					inputmode="decimal"
					bind:value={anticipoTexto}
				/>
				<FormFecha id="entrega" label="Entrega prometida" bind:value={entrega} />
				<div class="md:col-span-3">
					<FormTexto
						id="observaciones"
						label="Observaciones"
						rows={3}
						maxlength={2000}
						bind:value={observaciones}
					/>
				</div>
			</div>
		</Seccion>

		<div class="flex justify-end gap-2">
			<a class="btn btn-ghost btn-sm" href={resolve(`pedidos/${pedido.id}`)}>Cancelar</a>
			<button class="btn btn-primary btn-sm" type="submit" disabled={guardando || total === null}>
				{guardando ? 'Guardando...' : 'Guardar cambios'}
			</button>
		</div>
	</form>
</PageLayout>
