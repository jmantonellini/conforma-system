<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { Can, Icono, PageLayout, FormTexto, FormSelect, FormFecha } from '#lib/ui/index.ts';
	import { confirmar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import SelectorCliente from '#lib/modulos/finanzas/componentes/SelectorCliente.svelte';
	import ConfigFacturacionDialog from '#lib/modulos/finanzas/componentes/ConfigFacturacionDialog.svelte';
	import {
		emitirFactura,
		getBorradorFactura,
		getClienteFiscal,
		getConfigFacturacion,
		getPuntoVentaSugerido
	} from '#lib/modulos/finanzas/facturas.remote.ts';
	import { calcularFactura, esGravada, TASA_ALICUOTA } from '#lib/modulos/finanzas/facturas.ts';
	import {
		ALICUOTAS,
		CONCEPTOS_FACTURA,
		CONDICIONES_IVA,
		CONDICIONES_VENTA,
		DOCUMENTOS_RECEPTOR,
		ETIQUETA_ALICUOTA,
		ETIQUETA_CONCEPTO,
		ETIQUETA_CONDICION_IVA_CLIENTE,
		ETIQUETA_CONDICION_VENTA,
		ETIQUETA_FACTURA,
		letraParaCliente,
		tipoFactura,
		type Alicuota,
		type CondicionIva,
		type CondicionVenta,
		type ConceptoFactura
	} from '#lib/modulos/finanzas/tipos.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	type Linea = {
		clave: number;
		descripcion: string;
		cantidad: string;
		precio: string;
		origen: number | null;
		alicuota: Alicuota;
		linea_pedido_id: number | null;
	};

	const numeroParam = (nombre: string) => Number(page.url.searchParams.get(nombre)) || undefined;
	const pedidoId = numeroParam('pedido');
	const asociadaId = numeroParam('asociada');
	const copiarId = numeroParam('copiar');
	const clienteParam = numeroParam('cliente');
	const claseParam = page.url.searchParams.get('clase');
	const clase: 'factura' | 'credito' | 'debito' =
		asociadaId && (claseParam === 'debito' || claseParam === 'credito')
			? claseParam
			: asociadaId
				? 'credito'
				: 'factura';

	const [config, borrador, sugerido] = $derived(
		await Promise.all([
			getConfigFacturacion(),
			getBorradorFactura({
				pedido_id: pedidoId,
				asociada_id: asociadaId,
				copiar_id: copiarId,
				contacto_id: clienteParam
			}),
			getPuntoVentaSugerido({ contacto_id: clienteParam, factura_id: asociadaId ?? copiarId })
		])
	);
	const sinConexion = $derived(!config.simulada && !config.conectada);

	let claves = 0;
	const nuevaLinea = (parcial: Partial<Linea> = {}): Linea => ({
		clave: ++claves,
		descripcion: '',
		cantidad: '1',
		precio: '',
		origen: null,
		alicuota: '21',
		linea_pedido_id: null,
		...parcial
	});
	const inicio = untrack(() => {
		const b = borrador;
		const c = b?.cliente;
		const desdeBorrador = (b?.lineas ?? []).map((l) =>
			nuevaLinea({
				descripcion: l.descripcion,
				cantidad: String(l.cantidad),
				precio: l.precio_unitario ? formatearDosDecimales(l.precio_unitario) : '',
				origen: l.precio_origen,
				alicuota: l.alicuota,
				linea_pedido_id: l.linea_pedido_id
			})
		);
		return {
			contactoId: c ? String(c.id) : '',
			razonSocial: c?.razon_social ?? '',
			condicion: c?.condicion_iva ?? ('responsable_inscripto' as CondicionIva),
			documentoTipo: c?.documento_tipo ?? (DOCUMENTOS_RECEPTOR.CUIT as number),
			documento: c && c.documento !== '0' ? c.documento : '',
			domicilio: c?.domicilio ?? '',
			concepto: (b?.concepto ?? 3) as ConceptoFactura,
			condicionVenta: b?.condicion_venta ?? ('cuenta_corriente' as CondicionVenta),
			preciosConIva: b?.precios_con_iva ?? true,
			cotizacion: b?.cotizacion_usd ? formatearDosDecimales(b.cotizacion_usd) : '',
			observaciones: b?.observaciones ?? '',
			lineas: desdeBorrador.length ? desdeBorrador : [nuevaLinea()]
		};
	});

	let contactoId = $state(inicio.contactoId);
	let puntoVenta = $state(untrack(() => String(sugerido ?? '')));
	let puntoElegido = false;
	let razonSocial = $state(inicio.razonSocial);
	let condicion = $state<CondicionIva>(inicio.condicion);
	let documentoTipo = $state<number>(inicio.documentoTipo);
	let documento = $state(inicio.documento);
	let domicilio = $state(inicio.domicilio);
	let fecha = $state(fechaInput());
	let concepto = $state<ConceptoFactura>(inicio.concepto);
	let servicioDesde = $state(fechaInput());
	let servicioHasta = $state(fechaInput());
	let vencimientoPago = $state(fechaInput());
	let condicionVenta = $state<CondicionVenta>(inicio.condicionVenta);
	let preciosConIva = $state(inicio.preciosConIva);
	let cotizacion = $state(inicio.cotizacion);
	let observaciones = $state(inicio.observaciones);
	let lineas = $state<Linea[]>(inicio.lineas);
	const emision = new Envio();
	let dialogo = $state<ConfigFacturacionDialog>();

	function aplicarCliente(cliente: {
		id: number;
		razon_social: string;
		condicion_iva: CondicionIva;
		documento_tipo: number;
		documento: string;
		domicilio: string | null;
	}) {
		contactoId = String(cliente.id);
		razonSocial = cliente.razon_social;
		condicion = cliente.condicion_iva;
		documentoTipo = cliente.documento_tipo;
		documento = cliente.documento === '0' ? '' : cliente.documento;
		domicilio = cliente.domicilio ?? '';
	}

	const sedeElegida = $derived(
		config.puntos.find(({ numero }) => String(numero) === puntoVenta)?.sede
	);
	const bloqueado = $derived(Boolean(borrador?.asociada || borrador?.pedido));
	const letra = $derived(
		borrador?.asociada ? borrador.asociada.letra : letraParaCliente(condicion)
	);
	const tipo = $derived(tipoFactura(clase, letra));
	const desdeUsd = $derived(borrador?.moneda_origen === 'USD');
	const valor = (texto: string) => parsearNumeroDecimal(texto) ?? 0;
	const totales = $derived(
		calcularFactura(
			lineas.map((l) => ({
				cantidad: valor(l.cantidad),
				precio_unitario: valor(l.precio),
				alicuota: l.alicuota
			})),
			preciosConIva
		)
	);

	async function cambiarCliente(id: string) {
		contactoId = id;
		if (!id) return;
		await intentar({ error: 'No se pudo cargar el cliente' }, async () => {
			aplicarCliente(await getClienteFiscal(Number(id)));
			if (config.puntos.length < 2 || puntoElegido) return;
			const punto = await getPuntoVentaSugerido({ contacto_id: Number(id) });
			if (contactoId === id && !puntoElegido) puntoVenta = String(punto ?? '');
		});
	}

	function cambiarCondicion() {
		if (
			condicion === 'consumidor_final' &&
			documentoTipo === DOCUMENTOS_RECEPTOR.CUIT &&
			!documento
		) {
			documentoTipo = DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR;
		}
		if (letraParaCliente(condicion) === 'A') documentoTipo = DOCUMENTOS_RECEPTOR.CUIT;
	}

	function alternarIva() {
		const factor = (l: Linea) => (esGravada(l.alicuota) ? 1 + TASA_ALICUOTA[l.alicuota] : 1);
		for (const linea of lineas) {
			const precio = valor(linea.precio);
			if (!precio) continue;
			const nuevo = preciosConIva ? precio * factor(linea) : precio / factor(linea);
			linea.precio = formatearDosDecimales(redondearPrecio(nuevo));
		}
	}

	function recalcularCambio() {
		const cambio = valor(cotizacion);
		if (!cambio) return toast.error('Ingresá el tipo de cambio');
		for (const linea of lineas) {
			if (linea.origen === null) continue;
			const neto = linea.origen * cambio;
			const conIva = esGravada(linea.alicuota) ? neto * (1 + TASA_ALICUOTA[linea.alicuota]) : neto;
			linea.precio = formatearDosDecimales(redondearPrecio(preciosConIva ? conIva : neto));
		}
	}

	function ajustarTotal(texto: string) {
		const objetivo = parsearNumeroDecimal(texto);
		if (!objetivo || !totales.total) return;
		const factor = objetivo / totales.total;
		for (const linea of lineas) {
			const precio = valor(linea.precio);
			if (precio) linea.precio = formatearDosDecimales(redondearPrecio(precio * factor));
		}
		const diferencia = redondearPrecio(objetivo - totales.total);
		const ultima = lineas.findLast((l) => valor(l.precio) && valor(l.cantidad) === 1);
		if (ultima && Math.abs(diferencia) < 1) {
			const tasa = esGravada(ultima.alicuota) ? 1 + TASA_ALICUOTA[ultima.alicuota] : 1;
			const ajuste = preciosConIva ? diferencia : diferencia / tasa;
			ultima.precio = formatearDosDecimales(redondearPrecio(valor(ultima.precio) + ajuste));
		}
	}

	async function emitir(event: SubmitEvent) {
		event.preventDefault();
		if (emision.activo) return;
		if (!contactoId) return toast.error('Elegí el cliente');
		if (!config.puntos.length) return dialogo?.abrir(config);
		if (!puntoVenta) return toast.error('Elegí la sede que factura');
		const confirmado = await confirmar({
			titulo: `Emitir ${ETIQUETA_FACTURA[tipo]}`,
			accion: config.simulada ? 'Simular' : 'Emitir',
			peligro: false,
			mensaje: config.simulada
				? `Modo prueba: se genera un CAE ficticio y no se envía nada a ARCA. Total ${formatearMoneda(totales.total, 'ARS')}.`
				: `Se envía a ARCA para obtener el CAE por ${formatearMoneda(totales.total, 'ARS')} a ${razonSocial}${sedeElegida ? `, desde ${sedeElegida}` : ''}. Una vez autorizada no se puede borrar: solo se anula con una nota de crédito.`
		});
		if (!confirmado) return;
		await emision.intentar({ error: 'No se pudo emitir' }, async () => {
			const resultado = await emitirFactura({
				clase,
				punto_venta: Number(puntoVenta),
				contacto_id: Number(contactoId),
				pedido_id: borrador?.pedido_id ?? null,
				factura_asociada_id: borrador?.asociada?.id ?? null,
				razon_social: razonSocial,
				condicion_iva: condicion,
				documento_tipo: documentoTipo as 80 | 96 | 99,
				documento,
				domicilio,
				fecha,
				concepto,
				servicio_desde: concepto === 1 ? undefined : servicioDesde,
				servicio_hasta: concepto === 1 ? undefined : servicioHasta,
				vencimiento_pago: concepto === 1 ? undefined : vencimientoPago,
				condicion_venta: condicionVenta,
				precios_con_iva: preciosConIva,
				cotizacion_usd: desdeUsd ? valor(cotizacion) || null : null,
				observaciones,
				lineas: lineas
					.filter((l) => l.descripcion.trim() || valor(l.precio))
					.map((l) => ({
						descripcion: l.descripcion,
						cantidad: valor(l.cantidad),
						precio_unitario: valor(l.precio),
						alicuota: l.alicuota,
						linea_pedido_id: l.linea_pedido_id
					}))
			});
			if (resultado.estado === 'autorizada') toast.success(`Autorizada · CAE obtenido`);
			else if (resultado.estado === 'rechazada')
				toast.error(resultado.mensaje ?? 'ARCA rechazó el comprobante');
			else toast.warning(resultado.mensaje ?? 'Quedó sin CAE. Reintentá desde la factura.');
			goto(resolve(`finanzas/facturas/${resultado.id}`));
		});
	}
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<a class="link text-sm text-suave link-hover" href={resolve('finanzas/facturas')}>
				← Facturas
			</a>
			<h1 class="titulo-pagina flex flex-wrap items-center gap-2">
				{ETIQUETA_FACTURA[tipo]}
				{#if puntoVenta}
					<span class="font-mono text-base font-normal text-suave">
						PV {puntoVenta.padStart(4, '0')}
					</span>
				{/if}
			</h1>
			{#if borrador?.asociada}
				<p class="text-sm text-suave">
					Corrige la {borrador.asociada.codigo} por {formatearMoneda(
						borrador.asociada.total,
						'ARS'
					)}
				</p>
			{:else if borrador?.pedido}
				<p class="text-sm text-suave">
					Pedido
					<a class="font-mono link-hover" href={resolve(`pedidos/${borrador.pedido.id}`)}>
						{borrador.pedido.numero}
					</a>
				</p>
			{/if}
		</div>
		{#if config.simulada}
			<span class="badge badge-soft badge-warning">Modo prueba: no se envía a ARCA</span>
		{/if}
	</header>

	{#if sinConexion}
		<div role="alert" class="alert alert-warning">
			<Icono nombre="alerta" />
			<span>Tu empresa todavía no está conectada con ARCA.</span>
			<Can modulo="finanzas" accion="edit">
				<a class="btn btn-sm" href={resolve('finanzas/facturas/arca')}>Conectar</a>
			</Can>
		</div>
	{:else if !config.puntos.length}
		<div role="alert" class="alert alert-warning">
			<Icono nombre="alerta" />
			<span>Falta configurar el punto de venta de facturación electrónica.</span>
			<button class="btn btn-sm" onclick={() => dialogo?.abrir(config)}>Configurar</button>
		</div>
	{/if}

	<form class="flex flex-col gap-pagina" onsubmit={emitir}>
		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Cliente</h2>
				<div class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
					<div class="md:col-span-2">
						{#if bloqueado}
							<FormTexto
								label="Razón social"
								required
								asterisco={false}
								maxlength={200}
								bind:value={razonSocial}
							/>
						{:else}
							<SelectorCliente id="factura-cliente" valor={contactoId} alCambiar={cambiarCliente} />
						{/if}
					</div>
					<FormSelect
						label="Condición frente al IVA"
						ayuda={borrador?.asociada
							? 'Igual que la factura original'
							: `Corresponde factura ${letra}`}
						disabled={Boolean(borrador?.asociada)}
						bind:value={condicion}
						onchange={cambiarCondicion}
						opciones={CONDICIONES_IVA}
						etiquetas={ETIQUETA_CONDICION_IVA_CLIENTE}
					/>
					<div class="grid grid-cols-[6rem_1fr] gap-2">
						<FormSelect label="Documento" bind:value={documentoTipo} disabled={letra === 'A'}>
							<option value={DOCUMENTOS_RECEPTOR.CUIT}>CUIT</option>
							<option value={DOCUMENTOS_RECEPTOR.DNI}>DNI</option>
							<option value={DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR}>Sin doc.</option>
						</FormSelect>
						<FormTexto
							label="Número"
							class="font-mono"
							inputmode="numeric"
							maxlength={13}
							disabled={documentoTipo === DOCUMENTOS_RECEPTOR.SIN_IDENTIFICAR}
							bind:value={documento}
						/>
					</div>
					{#if !bloqueado && contactoId}
						<FormTexto
							label="Razón social en la factura"
							required
							asterisco={false}
							maxlength={200}
							bind:value={razonSocial}
						/>
					{/if}
					<div class={!bloqueado && contactoId ? 'xl:col-span-3' : 'md:col-span-2 xl:col-span-4'}>
						<FormTexto label="Domicilio" maxlength={300} bind:value={domicilio} />
					</div>
				</div>
			</div>
		</section>

		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Comprobante</h2>
				<div class="grid gap-4 md:grid-cols-4">
					{#if config.puntos.length > 1}
						<FormSelect
							label="Sede"
							required
							asterisco={false}
							bind:value={puntoVenta}
							onchange={() => (puntoElegido = true)}
						>
							<option value="" disabled>Elegí la sede</option>
							{#each config.puntos as { numero, sede } (numero)}
								<option value={String(numero)}>{sede} · {String(numero).padStart(4, '0')}</option>
							{/each}
						</FormSelect>
					{/if}
					<FormFecha
						label="Fecha"
						ayuda="ARCA acepta hasta 10 días atrás"
						required
						asterisco={false}
						bind:value={fecha}
					/>
					<FormSelect
						label="Concepto"
						bind:value={concepto}
						opciones={CONCEPTOS_FACTURA}
						etiquetas={ETIQUETA_CONCEPTO}
					/>
					<FormSelect
						label="Condición de venta"
						bind:value={condicionVenta}
						opciones={CONDICIONES_VENTA}
						etiquetas={ETIQUETA_CONDICION_VENTA}
					/>
					{#if concepto !== 1}
						<FormFecha
							label="Vencimiento del pago"
							required
							asterisco={false}
							bind:value={vencimientoPago}
						/>
						<FormFecha
							label="Período desde"
							required
							asterisco={false}
							bind:value={servicioDesde}
						/>
						<FormFecha
							label="Período hasta"
							required
							asterisco={false}
							bind:value={servicioHasta}
						/>
					{/if}
				</div>
			</div>
		</section>

		<section class="card">
			<div class="card-body gap-4">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<h2 class="card-title">Detalle</h2>
					<label class="label gap-2 text-sm">
						<input
							type="checkbox"
							class="toggle toggle-sm"
							bind:checked={preciosConIva}
							onchange={alternarIva}
						/>
						Precios con IVA incluido
					</label>
				</div>

				{#if desdeUsd}
					<div class="flex flex-wrap items-end gap-2 rounded-box bg-base-200 p-3 text-sm">
						<FormTexto
							label="Dólar para convertir"
							class="w-32 input-sm"
							inputmode="decimal"
							bind:value={cotizacion}
						/>
						<button type="button" class="btn btn-sm" onclick={recalcularCambio}>
							Recalcular precios
						</button>
						<span class="text-suave">
							El pedido está en dólares y la factura se emite en pesos.
							{#if !inicio.cotizacion}No se pudo traer el dólar BNA: ingresalo y tocá Recalcular.{/if}
						</span>
					</div>
				{/if}

				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead>
							<tr>
								<th class="min-w-64">Descripción</th>
								<th class="w-20 text-right">Cant.</th>
								<th class="w-36 text-right">
									Precio unit. {preciosConIva ? 'c/IVA' : 'neto'}
								</th>
								<th class="w-32">Alícuota</th>
								<th class="w-36 text-right">Importe</th>
								<th class="w-10"></th>
							</tr>
						</thead>
						<tbody>
							{#each lineas as linea, i (linea.clave)}
								<tr>
									<td>
										<input
											class="input w-full input-sm"
											aria-label="Descripción"
											maxlength="500"
											bind:value={linea.descripcion}
										/>
									</td>
									<td>
										<input
											class="numero input w-full input-sm"
											aria-label="Cantidad"
											inputmode="decimal"
											bind:value={linea.cantidad}
										/>
									</td>
									<td>
										<input
											class="numero input w-full input-sm"
											aria-label="Precio unitario"
											inputmode="decimal"
											placeholder="0"
											bind:value={linea.precio}
										/>
									</td>
									<td>
										<select
											class="select w-full min-w-32 select-sm"
											aria-label="Alícuota"
											bind:value={linea.alicuota}
										>
											{#each ALICUOTAS as opcion (opcion)}
												<option value={opcion}>{ETIQUETA_ALICUOTA[opcion]}</option>
											{/each}
										</select>
									</td>
									<td class="numero">{formatearMoneda(totales.lineas[i]?.importe ?? 0, 'ARS')}</td>
									<td>
										<button
											type="button"
											class="btn btn-square btn-ghost btn-xs"
											aria-label="Quitar línea"
											disabled={lineas.length === 1}
											onclick={() => lineas.splice(i, 1)}
										>
											<Icono nombre="cerrar" />
										</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div>
					<button
						type="button"
						class="btn btn-ghost btn-sm"
						onclick={() => lineas.push(nuevaLinea())}
					>
						<Icono nombre="mas_simple" /> Agregar línea
					</button>
				</div>

				<div class="grid gap-4 md:grid-cols-2">
					<div class="flex flex-col gap-3">
						<FormTexto label="Observaciones" rows={2} maxlength={500} bind:value={observaciones} />
						<FormTexto
							label="Llevar el total a"
							ayuda="Redondea los precios para que el total quede justo"
							class="w-48"
							inputmode="decimal"
							placeholder="Ej.: 4.264.000"
							onchange={(event) => ajustarTotal(event.currentTarget.value)}
						/>
					</div>
					<div class="flex min-w-0 flex-col gap-2 self-start">
						<table class="table table-sm">
							<tbody>
								{#if letra === 'A'}
									<tr>
										<td>Neto gravado</td>
										<td class="numero">{formatearMoneda(totales.neto_gravado, 'ARS')}</td>
									</tr>
									{#each totales.alicuotas.filter((a) => a.iva > 0) as alicuota (alicuota.alicuota)}
										<tr>
											<td>{ETIQUETA_ALICUOTA[alicuota.alicuota]}</td>
											<td class="numero">{formatearMoneda(alicuota.iva, 'ARS')}</td>
										</tr>
									{/each}
								{/if}
								{#if totales.no_gravado}
									<tr>
										<td>No gravado</td>
										<td class="numero">{formatearMoneda(totales.no_gravado, 'ARS')}</td>
									</tr>
								{/if}
								{#if totales.exento}
									<tr>
										<td>Exento</td>
										<td class="numero">{formatearMoneda(totales.exento, 'ARS')}</td>
									</tr>
								{/if}
								{#if letra === 'B'}
									<tr>
										<td class="text-suave">IVA contenido (Ley 27.743)</td>
										<td class="numero text-suave">
											{formatearMoneda(totales.iva, 'ARS')}
										</td>
									</tr>
								{/if}
							</tbody>
							<tfoot>
								<tr class="text-base">
									<th>Total</th>
									<th class="numero">{formatearMoneda(totales.total, 'ARS')}</th>
								</tr>
							</tfoot>
						</table>
						{#if borrador?.pedido}
							<p class="px-3 text-sm text-suave">
								Pedido {formatearMoneda(borrador.pedido.total, borrador.pedido.moneda)}
								{#if borrador.pedido.moneda === 'USD' && valor(cotizacion)}
									(≈ {formatearMoneda(
										redondearPrecio(borrador.pedido.total * valor(cotizacion)),
										'ARS'
									)})
								{/if}
								· ya facturado {formatearMoneda(borrador.pedido.facturado, 'ARS')}
							</p>
						{/if}
					</div>
				</div>
			</div>
		</section>

		<div class="flex justify-end gap-2">
			<a class="btn btn-ghost btn-sm" href={resolve('finanzas/facturas')}>Cancelar</a>
			<button
				class="btn btn-primary btn-sm"
				disabled={emision.activo || !totales.total || !config.puntos.length || sinConexion}
			>
				{#if emision.activo}<span class="loading loading-sm loading-spinner"></span>{/if}
				{config.simulada ? 'Simular emisión' : 'Emitir y pedir CAE'}
			</button>
		</div>
	</form>
</PageLayout>

<ConfigFacturacionDialog bind:this={dialogo} />
