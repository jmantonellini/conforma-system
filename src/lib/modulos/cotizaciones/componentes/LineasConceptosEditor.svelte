<script lang="ts">
	import { page } from '$app/state';
	import { onMount, untrack, type Snippet } from 'svelte';
	import CotizacionLineasTabla from '#lib/modulos/cotizaciones/componentes/CotizacionLineasTabla.svelte';
	import CotizacionNuevoInsumoDialog from '#lib/modulos/cotizaciones/componentes/CotizacionNuevoInsumoDialog.svelte';
	import PlantillaInsumosAplicar from '#lib/modulos/cotizaciones/componentes/PlantillaInsumosAplicar.svelte';
	import ResumenMargen from '#lib/modulos/cotizaciones/componentes/ResumenMargen.svelte';
	import { resumirMargen } from '#lib/modulos/cotizaciones/margen.ts';
	import ProductoRapido from '#lib/modulos/productos/componentes/ProductoRapido.svelte';
	import { Seccion } from '#lib/ui/index.ts';
	import {
		getProductoPrecioVenta,
		getProductoRecetaVenta
	} from '#lib/modulos/ventas/catalogo.remote.ts';
	import {
		llevaComposicion,
		type InsumoOpcion,
		type LineaEdicion,
		type MaterialPlantilla,
		type MaterialSnapshot,
		type ProductoOpcion
	} from '#lib/modulos/cotizaciones/tipos.ts';
	import type { StockDisponibilidad } from '#lib/modulos/stock/tipos.ts';
	import type { Moneda } from '#lib/utils/moneda.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import {
		MARGEN_MAX_PORCENTAJE,
		ajustarPrecioPorCambioDeCosto,
		calcularCostoComposicion,
		calcularPrecioVenta,
		normalizarPrecioPendiente,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	type Props = {
		documento: 'cotizaciones' | 'pedidos';
		lineas: LineaEdicion[];
		productos: ProductoOpcion[];
		onBuscarProducto?: (search: string) => Promise<void>;
		stockDisponibilidad?: StockDisponibilidad[];
		insumos: InsumoOpcion[];
		tiposInsumo: { id: number; nombre: string }[];
		categoriasInsumo: { id: number; nombre: string }[];
		unidadesInsumo: { id: number; nombre: string }[];
		bloqueada: boolean;
		moneda?: Moneda;
		factor?: number;
		contexto?: string;
		descuentoGlobal: number;
		totalBase: number;
		importeDescuento: number;
		incluirIva: boolean;
		importeIva: number;
		netoFinal?: number;
		onChange?: (lineas: LineaEdicion[]) => void;
		pie?: Snippet;
	};

	let {
		documento,
		lineas = $bindable(),
		productos,
		onBuscarProducto,
		stockDisponibilidad = [],
		insumos,
		tiposInsumo,
		categoriasInsumo,
		unidadesInsumo,
		bloqueada,
		moneda = 'USD',
		factor = 1,
		contexto = 'cotización',
		descuentoGlobal,
		totalBase,
		importeDescuento,
		incluirIva,
		importeIva,
		netoFinal,
		onChange,
		pie
	}: Props = $props();

	let siguienteId = $state(Date.now());
	const ventaNeta = $derived(netoFinal ?? redondearPrecio(totalBase - importeDescuento));
	const margenActual = $derived.by(() => {
		const { margen } = resumirMargen(lineas, ventaNeta);
		return margen !== null && margen > 0 && margen <= MARGEN_MAX_PORCENTAJE
			? redondearPrecio(margen)
			: null;
	});
	let solicitudProducto = 0;
	let nuevoInsumoAbierto = $state(false);
	let dialogoInsumo = $state<CotizacionNuevoInsumoDialog>();
	let productoRapido = $state<ProductoRapido>();
	let dialogoPlantilla = $state<PlantillaInsumosAplicar>();
	let lineaDestino: number | null = null;
	let creados = $state<ProductoOpcion[]>([]);
	let conocidos = $state<Record<number, ProductoOpcion>>(
		untrack(() => Object.fromEntries(productos.map((producto) => [producto.id, producto])))
	);
	let puedeCrearInsumo = $derived(can(page.data.user, page.data.permisos, 'insumos', 'create'));
	let puedeCrearProducto = $derived(can(page.data.user, page.data.permisos, 'productos', 'create'));
	const opcionesProductos = $derived.by(() => {
		const visibles: Record<number, ProductoOpcion> = {};
		for (const producto of [...creados, ...productos]) visibles[producto.id] ??= producto;
		for (const linea of lineas) {
			const id = Number(linea.producto_id);
			if (id && !visibles[id] && conocidos[id]) visibles[id] = conocidos[id];
		}
		return Object.values(visibles);
	});
	const atajosAgregar = [
		{ key: 'p', action: () => agregarLinea('producto') },
		{ key: 't', action: () => agregarLinea('concepto') },
		{ key: 'i', action: () => agregarLinea('insumo') }
	] as const;

	const enMoneda = (valorUsd: number | null | undefined) =>
		redondearPrecio((valorUsd ?? 0) * factor);

	function guardarLineas(nuevasLineas: LineaEdicion[]) {
		lineas = nuevasLineas;
		onChange?.(nuevasLineas);
	}

	function lineaVacia(tipo: LineaEdicion['tipo'], idx: number): LineaEdicion {
		return {
			idx,
			tipo,
			visible_cliente: tipo !== 'insumo',
			producto_id: '',
			stock_ubicacion_id: '',
			insumo_id: undefined,
			insumos_snapshot: [],
			unidad: '',
			descripcion: '',
			cantidad: 1,
			precio_unitario: 0,
			precio_lista_unitario: 0,
			precio_minimo_unitario: 0,
			costo_materiales: 0
		};
	}

	function agregarLinea(tipo: LineaEdicion['tipo']) {
		guardarLineas([...lineas, lineaVacia(tipo, siguienteId++)]);
	}

	function actualizarLinea(lineaId: number, cambios: Partial<LineaEdicion>) {
		guardarLineas(
			lineas.map((linea) => (linea.idx === lineaId ? { ...linea, ...cambios } : linea))
		);
	}

	function limpiarLinea(lineaId: number, tipo: LineaEdicion['tipo']) {
		actualizarLinea(lineaId, lineaVacia(tipo, lineaId));
	}

	async function seleccionarProducto(lineaId: number, productoId: string) {
		const solicitud = ++solicitudProducto;
		if (!productoId) {
			limpiarLinea(lineaId, 'producto');
			return;
		}
		const producto = opcionesProductos.find((item) => item.id === Number(productoId));
		if (!producto) return;
		conocidos[producto.id] = producto;

		let snapshot: MaterialSnapshot[] = [];
		const [recetaResultado, precioResultado] = await Promise.allSettled([
			getProductoRecetaVenta({ documento, productoId: Number(productoId) }),
			getProductoPrecioVenta({ documento, productoId: Number(productoId) })
		]);
		if (solicitud !== solicitudProducto) return;
		if (precioResultado.status === 'rejected') {
			toast.error('No se pudo calcular el precio del producto seleccionado');
			limpiarLinea(lineaId, 'producto');
			return;
		}
		const precioProducto = precioResultado.value;
		const sinReceta =
			recetaResultado.status === 'fulfilled' && !recetaResultado.value.recetaDirecta.length;
		if (recetaResultado.status === 'fulfilled') {
			const receta = recetaResultado.value;
			snapshot = receta.recetaDirecta.map((material) => {
				if (material.insumo_id) {
					const detalle = receta.receta.find((item) => item.insumo_id === material.insumo_id);
					const costo = enMoneda(detalle?.costo_unitario);
					return {
						insumo_id: material.insumo_id,
						codigo: detalle?.codigo ?? null,
						nombre: detalle?.nombre ?? 'Insumo',
						cantidad: material.cantidad,
						costo_unitario: costo,
						unidad: detalle?.unidad ?? '',
						subtotal: redondearPrecio(material.cantidad * costo)
					};
				}
				const nombre =
					receta.componentes.find((item) => item.componente_id === material.producto_id)?.nombre ??
					'Componente';
				return {
					producto_id: material.producto_id ?? null,
					nombre: `${nombre} (${material.cantidad}x)`,
					cantidad: material.cantidad,
					unidad: 'subproducto',
					costo_unitario: 0,
					subtotal: 0
				};
			});
		}

		actualizarLinea(lineaId, {
			tipo: 'producto',
			visible_cliente: true,
			producto_id: productoId,
			stock_ubicacion_id: '',
			insumo_id: undefined,
			nuevo_insumo: undefined,
			unidad: '',
			descripcion: producto.nombre,
			costo_materiales: enMoneda(precioProducto.costo_materiales),
			precio_lista_unitario: enMoneda(precioProducto.precio_venta),
			precio_minimo_unitario: enMoneda(precioProducto.costo_materiales),
			precio_unitario: enMoneda(precioProducto.precio_venta),
			insumos_snapshot: snapshot,
			receta_pendiente: sinReceta
		});
	}

	function datosLineaInsumo(insumo: InsumoOpcion): Partial<LineaEdicion> {
		return {
			tipo: 'insumo',
			visible_cliente: false,
			producto_id: '',
			insumo_id: insumo.id,
			nuevo_insumo: undefined,
			descripcion: insumo.nombre,
			unidad: insumo.unidad,
			precio_unitario: enMoneda(insumo.costo_unitario),
			precio_lista_unitario: enMoneda(insumo.costo_unitario),
			precio_minimo_unitario: enMoneda(insumo.costo_unitario),
			costo_materiales: enMoneda(insumo.costo_unitario),
			insumos_snapshot: [materialDeInsumo(insumo, 1)]
		};
	}

	function materialDeInsumo(insumo: InsumoOpcion, cantidad: number): MaterialSnapshot {
		const costo = enMoneda(insumo.costo_unitario);
		return {
			insumo_id: insumo.id,
			codigo: insumo.codigo,
			nombre: insumo.nombre,
			cantidad,
			unidad: insumo.unidad,
			costo_unitario: costo,
			subtotal: redondearPrecio(cantidad * costo)
		};
	}

	function seleccionarInsumo(lineaId: number, insumoId: string) {
		const insumo = insumos.find((item) => item.id === Number(insumoId));
		if (!insumo) {
			limpiarLinea(lineaId, 'insumo');
			return;
		}
		actualizarLinea(lineaId, datosLineaInsumo(insumo));
	}

	function cargarPlantillaEnLineas(materiales: MaterialPlantilla[]) {
		guardarLineas([
			...lineas,
			...materiales.map((material) => ({
				...lineaVacia('insumo', siguienteId++),
				...datosLineaInsumo(material),
				cantidad: material.cantidad
			}))
		]);
		toast.success(
			materiales.length === 1 ? 'Se agregó 1 línea' : `Se agregaron ${materiales.length} líneas`
		);
	}

	function cargarPlantillaEnTrabajo(nombre: string, materiales: MaterialPlantilla[]) {
		const linea = { ...lineaVacia('concepto', siguienteId++), descripcion: nombre };
		guardarLineas([...lineas, { ...linea, ...cambiosComposicion(linea, materiales) }]);
		toast.success('Se agregó un trabajo con los materiales de la plantilla');
	}

	function cargarPlantillaEnComposicion(lineaId: number, materiales: MaterialPlantilla[]) {
		const linea = lineas.find((item) => item.idx === lineaId);
		if (!linea || !llevaComposicion(linea)) return;
		const nuevos = materiales.filter(
			(material) => !linea.insumos_snapshot.some((actual) => actual.insumo_id === material.id)
		);
		if (nuevos.length) actualizarLinea(lineaId, cambiosComposicion(linea, nuevos));
		const repetidos = materiales.length - nuevos.length;
		if (repetidos) {
			toast.warning(
				`Insumos agregados: ${nuevos.length}. Ya estaban y no se tocaron: ${repetidos}.`
			);
		} else {
			toast.success(
				nuevos.length === 1 ? 'Se agregó 1 insumo' : `Se agregaron ${nuevos.length} insumos`
			);
		}
	}

	function cambiosComposicion(
		linea: LineaEdicion,
		materiales: MaterialPlantilla[]
	): Partial<LineaEdicion> {
		const snapshot = [
			...linea.insumos_snapshot,
			...materiales.map((material) => materialDeInsumo(material, material.cantidad))
		];
		const costo = calcularCostoComposicion(snapshot);
		const precio = precioParaCosto(linea, costo);
		return {
			insumos_snapshot: snapshot,
			costo_materiales: costo,
			precio_lista_unitario: precio,
			precio_unitario: precio
		};
	}

	const precioMinimo = (linea: LineaEdicion) =>
		linea.tipo === 'concepto' ? 0 : linea.precio_minimo_unitario;

	function margenDe(linea: LineaEdicion) {
		if (linea.precio_unitario <= 0 || linea.costo_materiales <= 0) return null;
		const margen = (1 - linea.costo_materiales / linea.precio_unitario) * 100;
		return margen >= 0 && margen <= MARGEN_MAX_PORCENTAJE ? margen : null;
	}

	function precioConMargen(linea: LineaEdicion, costo: number, margen: number) {
		return redondearPrecio(Math.max(calcularPrecioVenta(costo, margen), precioMinimo(linea)));
	}

	function precioParaCosto(linea: LineaEdicion, costoNuevo: number) {
		const margen = margenDe(linea) ?? (linea.precio_unitario <= 0 ? margenActual : null);
		if (margen === null || costoNuevo <= 0) {
			return ajustarPrecioPorCambioDeCosto(
				linea.precio_lista_unitario,
				linea.costo_materiales,
				costoNuevo
			);
		}
		return precioConMargen(linea, costoNuevo, margen);
	}

	function actualizarCostoLinea(lineaId: number, costo: number) {
		const linea = lineas.find((item) => item.idx === lineaId);
		if (!linea) return;
		const costoNuevo = Math.max(redondearPrecio(costo), 0);
		if (!linea.visible_cliente) {
			actualizarLinea(lineaId, { costo_materiales: costoNuevo });
			return;
		}
		const precio = precioParaCosto(linea, costoNuevo);
		actualizarLinea(lineaId, {
			costo_materiales: costoNuevo,
			precio_lista_unitario: precio,
			precio_unitario: precio
		});
	}

	function actualizarMargenLinea(lineaId: number, valor: string) {
		const linea = lineas.find((item) => item.idx === lineaId);
		const margen = parsearNumeroDecimal(valor);
		if (!linea || margen === null || linea.costo_materiales <= 0) return;
		const acotado = Math.min(Math.max(margen, 0), MARGEN_MAX_PORCENTAJE);
		const precio = precioConMargen(linea, linea.costo_materiales, acotado);
		actualizarLinea(lineaId, { precio_lista_unitario: precio, precio_unitario: precio });
	}

	function agregarTrabajoConPrecio(venta: number) {
		const precio = redondearPrecio(venta);
		guardarLineas([
			{
				...lineaVacia('concepto', siguienteId++),
				precio_lista_unitario: precio,
				precio_unitario: precio
			},
			...lineas
		]);
	}

	function actualizarPrecioLinea(lineaId: number, valor: string) {
		const ingresado = parsearNumeroDecimal(valor);
		const linea = lineas.find((item) => item.idx === lineaId);
		if (!linea) return;
		const precioBase = normalizarPrecioPendiente(
			ingresado ?? valor,
			linea.tipo === 'concepto' ? 0 : linea.precio_minimo_unitario
		);
		const precio = redondearPrecio(
			Math.max(precioBase, linea.tipo === 'concepto' ? 0 : linea.precio_minimo_unitario)
		);
		actualizarLinea(lineaId, { precio_lista_unitario: precio, precio_unitario: precio });
	}

	function agregarInsumoAsociado(lineaId: number, insumoId: number, cantidad: number) {
		const insumo = insumos.find((item) => item.id === insumoId);
		const linea = lineas.find((item) => item.idx === lineaId);
		if (!insumo || !linea || !llevaComposicion(linea)) return;
		if (linea.insumos_snapshot.some((material) => material.insumo_id === insumoId)) return;

		actualizarLinea(lineaId, cambiosComposicion(linea, [{ ...insumo, cantidad }]));
	}

	function quitarInsumoAsociado(lineaId: number, indice: number) {
		const linea = lineas.find((item) => item.idx === lineaId);
		if (!linea || !llevaComposicion(linea)) return;

		const snapshot = linea.insumos_snapshot.filter((_, index) => index !== indice);
		const precio = precioParaCosto(linea, calcularCostoComposicion(snapshot));
		actualizarLinea(lineaId, {
			insumos_snapshot: snapshot,
			costo_materiales: calcularCostoComposicion(snapshot),
			precio_lista_unitario: precio,
			precio_unitario: precio
		});
	}

	function eliminarLinea(lineaId: number) {
		const linea = lineas.find((item) => item.idx === lineaId);
		if (lineas.length > 1 && !linea?.bloqueo) {
			guardarLineas(lineas.filter((item) => item.idx !== lineaId));
		}
	}

	function crearProducto(lineaId: number, texto: string) {
		if (bloqueada || !puedeCrearProducto) return;
		lineaDestino = lineaId;
		productoRapido?.abrir(texto);
	}

	function productoCreado(producto: { id: number; nombre: string }) {
		creados = [
			{
				id: producto.id,
				nombre: producto.nombre,
				costo_materiales: 0,
				precio_venta: 0,
				receta_pendiente: true
			},
			...creados
		];
		if (lineaDestino !== null) void seleccionarProducto(lineaDestino, String(producto.id));
		lineaDestino = null;
	}

	function crearInsumo(lineaId: number, texto: string) {
		if (bloqueada || !puedeCrearInsumo) return;
		lineaDestino = lineaId;
		dialogoInsumo?.abrir(texto);
	}

	function agregarNuevoInsumo(nuevo: NonNullable<LineaEdicion['nuevo_insumo']>) {
		const destino = lineaDestino;
		lineaDestino = null;
		const linea = {
			...lineaVacia('insumo', destino ?? siguienteId++),
			nuevo_insumo: nuevo,
			descripcion: nuevo.nombre,
			unidad: nuevo.unidad,
			precio_unitario: redondearPrecio(nuevo.costo_unitario),
			precio_lista_unitario: redondearPrecio(nuevo.costo_unitario),
			precio_minimo_unitario: redondearPrecio(nuevo.costo_unitario),
			costo_materiales: redondearPrecio(nuevo.costo_unitario)
		};
		guardarLineas(
			destino === null
				? [...lineas, linea]
				: lineas.map((actual) => (actual.idx === destino ? linea : actual))
		);
	}

	onMount(() => {
		const handleKeydown = (event: KeyboardEvent) => {
			if (
				event.target instanceof HTMLElement &&
				['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)
			) {
				return;
			}
			if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
			const atajo = atajosAgregar.find((item) => item.key === event.key.toLowerCase());
			if (!atajo || bloqueada) return;
			event.preventDefault();
			atajo.action();
		};
		document.addEventListener('keydown', handleKeydown);
		return () => document.removeEventListener('keydown', handleKeydown);
	});
</script>

<Seccion titulo={contexto === 'pedido' ? 'Conceptos del pedido' : 'Líneas de cotización'}>
	<div class="flex flex-col gap-4">
		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				class="btn btn-outline btn-primary btn-sm"
				disabled={bloqueada}
				onclick={() => agregarLinea('producto')}
			>
				<span>Producto</span><kbd class="kbd kbd-xs">Alt+Shift+P</kbd>
			</button>
			<button
				type="button"
				class="btn btn-outline btn-accent btn-sm"
				disabled={bloqueada}
				title="Reparaciones, obras industriales o arquitectónicas: descripción libre con materiales y horas"
				onclick={() => agregarLinea('concepto')}
			>
				<span>Trabajo / servicio</span><kbd class="kbd kbd-xs">Alt+Shift+T</kbd>
			</button>
			<button
				type="button"
				class="btn btn-outline btn-secondary btn-sm"
				disabled={bloqueada}
				title="Material o repuesto que se vende tal cual"
				onclick={() => agregarLinea('insumo')}
			>
				<span>Insumo</span><kbd class="kbd kbd-xs">Alt+Shift+I</kbd>
			</button>
			{#if documento === 'cotizaciones'}
				<button
					type="button"
					class="btn btn-outline btn-sm"
					disabled={bloqueada}
					title="Cargar de una vez los insumos de una plantilla"
					onclick={() => dialogoPlantilla?.abrir()}
				>
					Plantilla de insumos
				</button>
			{/if}
		</div>
		<CotizacionLineasTabla
			{lineas}
			{bloqueada}
			{moneda}
			productos={opcionesProductos}
			onCrearProducto={puedeCrearProducto ? crearProducto : undefined}
			onCrearInsumo={puedeCrearInsumo ? crearInsumo : undefined}
			{onBuscarProducto}
			{insumos}
			{descuentoGlobal}
			{totalBase}
			{importeDescuento}
			{incluirIva}
			{importeIva}
			onAgregarInsumoAsociado={agregarInsumoAsociado}
			onQuitarInsumoAsociado={quitarInsumoAsociado}
			onCargarPlantilla={documento === 'cotizaciones'
				? (lineaId) => dialogoPlantilla?.abrir(lineaId)
				: undefined}
			onEliminar={eliminarLinea}
			onSeleccionarProducto={seleccionarProducto}
			onSeleccionarInsumo={seleccionarInsumo}
			onActualizarCantidad={(lineaId, cantidad) => actualizarLinea(lineaId, { cantidad })}
			onActualizarDescripcion={(lineaId, descripcion) => actualizarLinea(lineaId, { descripcion })}
			onActualizarPrecio={actualizarPrecioLinea}
			onCambiarVisibilidad={(lineaId, visible) =>
				actualizarLinea(lineaId, { visible_cliente: visible })}
			onActualizarCostoInterno={actualizarCostoLinea}
			onActualizarMargen={actualizarMargenLinea}
		/>
		<ResumenMargen
			{lineas}
			neto={ventaNeta}
			descuento={descuentoGlobal}
			{moneda}
			{bloqueada}
			onCambiar={guardarLineas}
			onAgregarTrabajo={agregarTrabajoConPrecio}
		/>
		{#if contexto === 'pedido'}
			{@const lineasConStock = lineas.filter(
				(linea) =>
					linea.tipo === 'producto' &&
					stockDisponibilidad.some(
						(stock) => stock.producto_id === Number(linea.producto_id) && stock.disponible > 0
					)
			)}
			{#if lineasConStock.length}
				<fieldset class="fieldset seccion">
					<legend class="fieldset-legend">Origen de productos</legend>
					<div class="flex flex-col gap-3">
						{#each lineasConStock as linea (linea.idx)}
							{@const ubicaciones = stockDisponibilidad.filter(
								(stock) => stock.producto_id === Number(linea.producto_id) && stock.disponible > 0
							)}
							<div
								class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(16rem,1fr)] sm:items-center"
							>
								<span class="text-sm font-medium">{linea.descripcion} · {linea.cantidad} u.</span>
								<select
									class="select select-sm"
									value={linea.stock_ubicacion_id ?? ''}
									disabled={bloqueada}
									onchange={(event) =>
										actualizarLinea(linea.idx, {
											stock_ubicacion_id: event.currentTarget.value
										})}
								>
									<option value="">Fabricar (flujo habitual)</option>
									{#each ubicaciones as ubicacion (`${linea.idx}-${ubicacion.ubicacion_id}`)}
										<option
											value={String(ubicacion.ubicacion_id)}
											disabled={ubicacion.disponible < linea.cantidad}
										>
											{ubicacion.ubicacion_nombre} · {ubicacion.disponible} disponibles
										</option>
									{/each}
								</select>
							</div>
						{/each}
					</div>
				</fieldset>
			{/if}
		{/if}
	</div>
	{@render pie?.()}
</Seccion>

{#if documento === 'cotizaciones'}
	<PlantillaInsumosAplicar
		bind:this={dialogoPlantilla}
		onLineas={cargarPlantillaEnLineas}
		onTrabajo={cargarPlantillaEnTrabajo}
		onComposicion={cargarPlantillaEnComposicion}
	/>
{/if}

<ProductoRapido bind:this={productoRapido} onCreado={productoCreado} />

<CotizacionNuevoInsumoDialog
	bind:this={dialogoInsumo}
	bind:open={nuevoInsumoAbierto}
	{contexto}
	tipos={tiposInsumo}
	categorias={categoriasInsumo}
	unidades={unidadesInsumo}
	onAgregar={agregarNuevoInsumo}
/>
