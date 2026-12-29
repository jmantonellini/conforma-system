<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PageLayout, FormTexto, FormSelect, FormFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import ImputacionesCompra from '#lib/modulos/finanzas/componentes/ImputacionesCompra.svelte';
	import SelectorProveedor from '#lib/modulos/finanzas/componentes/SelectorProveedor.svelte';
	import { getPlanCuentas } from '#lib/modulos/finanzas/contabilidad.remote.ts';
	import {
		crearComprobante,
		editarComprobante,
		getCondicionesProveedor,
		getRegimenes,
		type getComprobante
	} from '#lib/modulos/finanzas/compras.remote.ts';
	import { getOrdenesCompraProveedor } from '#lib/modulos/compras/compras.remote.ts';
	import { ESTADO_ORDEN_COMPRA } from '#lib/modulos/compras/tipos.ts';
	import {
		CATEGORIAS_COMPRA,
		ETIQUETA_CATEGORIA,
		ETIQUETA_COMPROBANTE,
		TIPOS_COMPROBANTE_COMPRA,
		discriminaIva,
		esNotaCredito,
		type CategoriaCompra,
		type TipoComprobanteCompra
	} from '#lib/modulos/finanzas/tipos.ts';
	import { fechaInput, sumarDias } from '#lib/utils/fechas.ts';
	import { NOMBRE_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	type Comprobante = Awaited<ReturnType<typeof getComprobante>>;
	let { comprobante }: { comprobante?: Comprobante } = $props();

	const inicial = untrack(() => comprobante);
	const conPagos =
		!!inicial && (inicial.pagado_previo > 0.009 || inicial.pagos.some((p) => !p.anulado));

	let proveedorId = $state(
		inicial ? String(inicial.proveedor_id) : (page.url.searchParams.get('proveedor') ?? '')
	);
	let condiciones = $state<Awaited<ReturnType<typeof getCondicionesProveedor>> | null>(null);

	async function cargarCondiciones(id: string) {
		condiciones = id ? await getCondicionesProveedor(Number(id)) : null;
	}

	onMount(() => {
		void cargarCondiciones(proveedorId);
	});

	let tipo = $state<TipoComprobanteCompra>(inicial?.tipo ?? 'FA');
	let puntoVenta = $state(inicial?.punto_venta ? String(inicial.punto_venta) : '');
	let numero = $state(inicial?.numero ? String(inicial.numero) : '');
	let fecha = $state(fechaInput(inicial?.fecha));
	let vencimientoElegido = $state<string | null>(
		inicial ? (inicial.fecha_vencimiento ? fechaInput(inicial.fecha_vencimiento) : '') : null
	);
	const vencimiento = $derived(
		vencimientoElegido ??
			(condiciones?.plazo_pago_dias && fecha ? sumarDias(fecha, condiciones.plazo_pago_dias) : '')
	);
	let moneda = $state<Moneda>(inicial?.moneda ?? 'ARS');
	let tipoCambio = $state(inicial?.tipo_cambio ? formatearDosDecimales(inicial.tipo_cambio) : '');
	let categoriaElegida = $state<CategoriaCompra | null>(inicial?.categoria ?? null);
	const categoria = $derived<CategoriaCompra>(
		categoriaElegida ?? condiciones?.categoria_gasto ?? 'materia_prima'
	);
	let descripcion = $state(inicial?.descripcion ?? '');
	let regimen = $state(inicial?.regimen_ganancias ?? '');
	const envio = new Envio();
	let cuentas = $state<ImputacionesCompra>();
	let ordenId = $state(
		inicial ? String(inicial.orden_compra_id ?? '') : (page.url.searchParams.get('orden') ?? '')
	);

	const regimenes = $derived(await getRegimenes());
	const conPlan = $derived((await getPlanCuentas()).some((c) => c.imputable && c.activa));
	const ordenes = $derived(
		proveedorId
			? await getOrdenesCompraProveedor({
					proveedor_id: Number(proveedorId),
					incluir: Number(ordenId) || undefined
				})
			: []
	);
	const orden = $derived(ordenes.find((o) => String(o.id) === ordenId));

	const CAMPOS = [
		{ clave: 'neto_gravado', etiqueta: 'Neto gravado' },
		{ clave: 'iva_21', etiqueta: 'IVA 21%' },
		{ clave: 'iva_105', etiqueta: 'IVA 10,5%' },
		{ clave: 'iva_27', etiqueta: 'IVA 27%' },
		{ clave: 'no_gravado', etiqueta: 'No gravado' },
		{ clave: 'exento', etiqueta: 'Exento' },
		{ clave: 'percepcion_iva', etiqueta: 'Percepción IVA' },
		{ clave: 'percepcion_iibb', etiqueta: 'Percepción IIBB' },
		{ clave: 'otros_impuestos', etiqueta: 'Otros impuestos' }
	] as const;
	type Campo = (typeof CAMPOS)[number]['clave'];

	const importeInicial = (campo: Campo) => {
		if (!inicial) return '';
		const valor =
			!discriminaIva(inicial.tipo) && campo === 'neto_gravado'
				? inicial.neto_gravado + inicial.no_gravado
				: !discriminaIva(inicial.tipo) && campo === 'no_gravado'
					? 0
					: inicial[campo];
		return valor ? formatearDosDecimales(valor) : '';
	};
	let importes = $state(
		Object.fromEntries(CAMPOS.map((c) => [c.clave, importeInicial(c.clave)])) as Record<
			Campo,
			string
		>
	);

	const conIva = $derived(discriminaIva(tipo));
	const visibles = $derived<(typeof CAMPOS)[number][]>(
		conIva
			? [...CAMPOS]
			: CAMPOS.filter((c) => !['iva_21', 'iva_105', 'iva_27', 'percepcion_iva'].includes(c.clave))
	);
	const valor = (campo: Campo) => parsearNumeroDecimal(importes[campo]) ?? 0;
	const total = $derived(redondearPrecio(visibles.reduce((s, c) => s + valor(c.clave), 0)));
	const neto = $derived(
		redondearPrecio(
			visibles
				.filter((c) => ['neto_gravado', 'no_gravado', 'exento'].includes(c.clave))
				.reduce((s, c) => s + valor(c.clave), 0)
		)
	);
	const netoOrden = $derived((esNotaCredito(tipo) ? -1 : 1) * neto);

	function calcularIva() {
		const neto = valor('neto_gravado');
		if (neto) importes.iva_21 = formatearDosDecimales(redondearPrecio(neto * 0.21));
	}

	async function guardar(pagar: boolean) {
		if (envio.activo) return;
		if (!proveedorId) return toast.error('Elegí el proveedor');
		await envio.intentar({ error: 'No se pudo guardar el comprobante' }, async () => {
			const numeros = Object.fromEntries(
				CAMPOS.map((c) => [c.clave, visibles.some((v) => v.clave === c.clave) ? valor(c.clave) : 0])
			) as Record<Campo, number>;
			if (!conIva) numeros.neto_gravado = 0;
			if (!conIva) numeros.no_gravado += valor('neto_gravado');
			const datos = {
				proveedor_id: Number(proveedorId),
				tipo,
				punto_venta: Number(puntoVenta) || undefined,
				numero: Number(numero) || undefined,
				fecha,
				fecha_vencimiento: vencimiento || undefined,
				moneda,
				tipo_cambio: moneda === 'USD' ? (parsearNumeroDecimal(tipoCambio) ?? undefined) : undefined,
				...numeros,
				categoria,
				descripcion,
				regimen_ganancias: regimen,
				orden_compra_id: orden ? orden.id : undefined,
				imputaciones: cuentas?.leer() ?? []
			};
			if (inicial) {
				await editarComprobante({ id: inicial.id, ...datos });
				toast.success('Comprobante actualizado');
				goto(resolve(`finanzas/compras/${inicial.id}`));
				return;
			}
			const { id } = await crearComprobante(datos);
			toast.success('Comprobante cargado');
			goto(
				pagar
					? resolve(`finanzas/pagos/nueva?proveedor=${proveedorId}&comprobante=${id}`)
					: resolve(`finanzas/compras/${id}`)
			);
		});
	}
</script>

<PageLayout>
	<header>
		<a
			class="link text-sm text-suave link-hover"
			href={inicial ? resolve(`finanzas/compras/${inicial.id}`) : resolve('finanzas/compras')}
		>
			← {inicial ? inicial.codigo : 'Compras'}
		</a>
		<h1 class="titulo-pagina">
			{inicial ? 'Editar comprobante de compra' : 'Cargar comprobante de compra'}
		</h1>
		{#if conPagos}
			<p class="text-sm text-suave">
				Ya tiene pagos: se corrigen el número, las fechas y la clasificación. Para cambiar importes,
				anulá primero la orden de pago.
			</p>
		{/if}
	</header>

	<form
		class="flex flex-col gap-pagina"
		onsubmit={(event) => {
			event.preventDefault();
			guardar(false);
		}}
	>
		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Comprobante</h2>
				<div class="grid gap-4 md:grid-cols-4">
					<div class="md:col-span-2">
						{#if inicial}
							<FormTexto label="Proveedor" disabled value={inicial.proveedor} />
						{:else}
							<SelectorProveedor bind:valor={proveedorId} alCambiar={cargarCondiciones} />
						{/if}
					</div>
					<FormSelect
						label="Tipo"
						disabled={conPagos}
						bind:value={tipo}
						opciones={TIPOS_COMPROBANTE_COMPRA}
						etiquetas={ETIQUETA_COMPROBANTE}
					/>
					<div class="grid grid-cols-[5rem_1fr] gap-2">
						<FormTexto
							label="P. venta"
							class="font-mono"
							inputmode="numeric"
							maxlength={5}
							placeholder="0001"
							bind:value={puntoVenta}
						/>
						<FormTexto
							label="Número"
							class="font-mono"
							inputmode="numeric"
							maxlength={8}
							bind:value={numero}
						/>
					</div>
					<FormFecha label="Fecha" required asterisco={false} bind:value={fecha} />
					<FormFecha
						label="Vencimiento"
						bind:value={() => vencimiento, (valor) => (vencimientoElegido = valor)}
					/>
					<FormSelect
						label="Moneda"
						disabled={conPagos}
						opciones={['ARS', 'USD']}
						etiquetas={NOMBRE_MONEDA}
						bind:value={moneda}
					/>
					{#if moneda === 'USD'}
						<FormTexto label="Tipo de cambio" inputmode="decimal" bind:value={tipoCambio} />
					{/if}
					{#if ordenes.length}
						<FormSelect label="Orden de compra" bind:value={ordenId} vacia="Sin orden">
							{#each ordenes as opcion (opcion.id)}
								<option value={String(opcion.id)}>
									{opcion.codigo} · {ESTADO_ORDEN_COMPRA[opcion.estado].nombre}
								</option>
							{/each}
						</FormSelect>
					{/if}
				</div>
				{#if orden}
					{@const facturado = orden.facturado + (moneda === orden.moneda ? netoOrden : 0)}
					<p class={['text-sm', facturado > orden.total * 1.01 ? 'text-warning' : 'text-suave']}>
						{orden.codigo} por {formatearMoneda(orden.total, orden.moneda)}.
						{#if orden.facturado}Ya facturado {formatearMoneda(orden.facturado, orden.moneda)}.{/if}
						{#if facturado > orden.total * 1.01}
							Con este comprobante se factura más de lo pedido.
						{/if}
					</p>
				{/if}
			</div>
		</section>

		<section class="card">
			<div class="card-body gap-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h2 class="card-title">Importes</h2>
					{#if conIva && !conPagos}
						<button type="button" class="btn btn-ghost btn-sm" onclick={calcularIva}>
							Calcular IVA 21% sobre el neto
						</button>
					{/if}
				</div>
				<div class="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
					{#each visibles as campo (campo.clave)}
						<FormTexto
							label={!conIva && campo.clave === 'neto_gravado' ? 'Importe' : campo.etiqueta}
							class="numero"
							inputmode="decimal"
							placeholder="0"
							disabled={conPagos}
							bind:value={importes[campo.clave]}
						/>
					{/each}
				</div>
				<p class="text-right text-lg">
					Total <strong class="tabular-nums">{formatearMoneda(total, moneda)}</strong>
				</p>
			</div>
		</section>

		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Clasificación</h2>
				{#if conPlan}
					<ImputacionesCompra
						bind:this={cuentas}
						{neto}
						{moneda}
						iniciales={inicial?.imputaciones}
						sugerida={condiciones?.cuenta_sugerida}
					/>
				{/if}
				<div class={['grid gap-4', conPlan ? 'md:grid-cols-2' : 'md:grid-cols-3']}>
					{#if !conPlan}
						<FormSelect
							label="Categoría de gasto"
							bind:value={() => categoria, (valor) => (categoriaElegida = valor)}
							opciones={CATEGORIAS_COMPRA}
							etiquetas={ETIQUETA_CATEGORIA}
						/>
					{/if}
					<FormSelect
						label="Régimen de Ganancias"
						ayuda="Vacío = el del proveedor"
						disabled={conPagos}
						bind:value={regimen}
						vacia="El del proveedor"
					>
						{#each regimenes.filter((r) => r.activo) as opcion (opcion.id)}
							<option value={opcion.codigo}>{opcion.codigo} · {opcion.descripcion}</option>
						{/each}
					</FormSelect>
					<FormTexto
						label="Detalle"
						maxlength={300}
						placeholder="Ej.: chapa inoxidable 304 1,5 mm"
						bind:value={descripcion}
					/>
				</div>
			</div>
		</section>

		<div class="flex justify-end gap-2">
			<a
				class="btn btn-ghost btn-sm"
				href={inicial ? resolve(`finanzas/compras/${inicial.id}`) : resolve('finanzas/compras')}
			>
				Cancelar
			</a>
			{#if !inicial}
				<button
					type="button"
					class="btn btn-sm"
					disabled={envio.activo || !total}
					onclick={() => guardar(true)}
				>
					Guardar y pagar
				</button>
			{/if}
			<button class="btn btn-primary btn-sm" disabled={envio.activo || !total}>
				{#if envio.activo}<span class="loading loading-sm loading-spinner"></span>{/if}
				Guardar
			</button>
		</div>
	</form>
</PageLayout>
