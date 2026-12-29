<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		EncabezadoPagina,
		EstadoBadge,
		Icono,
		PageLayout,
		FormFecha,
		FormSelect,
		FormTexto
	} from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import {
		crearRecibo,
		getFacturasConSaldo,
		getPedidosConSaldo
	} from '#lib/modulos/finanzas/cobranzas.remote.ts';
	import { cobrables, imputacionesDe, repartir } from '#lib/modulos/finanzas/cobrables.ts';
	import SelectorCliente from '#lib/modulos/finanzas/componentes/SelectorCliente.svelte';
	import { getCuentas } from '#lib/modulos/finanzas/tesoreria.remote.ts';
	import {
		ETIQUETA_IMPUESTO,
		ETIQUETA_MEDIO,
		IMPUESTOS_RETENCION,
		type ImpuestoRetencion,
		type TipoMedio
	} from '#lib/modulos/finanzas/tipos.ts';
	import { getDolarBNA } from '#lib/modulos/ventas/moneda.remote.ts';
	import { fechaInput, formatearFecha } from '#lib/utils/fechas.ts';
	import {
		NOMBRE_MONEDA,
		SIMBOLO_MONEDA,
		convertirEntreMonedas,
		type Moneda
	} from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	type MedioCobro = Exclude<TipoMedio, 'ajuste'>;
	type Medio = {
		clave: number;
		tipo: MedioCobro;
		importe: string;
		cuenta_id: string;
		detalle: string;
		electronico: boolean;
		banco: string;
		numero: string;
		librador: string;
		cuit_librador: string;
		fecha_pago: string;
		impuesto: ImpuestoRetencion;
		certificado: string;
	};

	let contactoId = $state(page.url.searchParams.get('cliente') ?? '');
	const [cuentas, dolar] = $derived(await Promise.all([getCuentas(), getDolarBNA()]));
	let fecha = $state(fechaInput());
	let moneda = $state<Moneda>('ARS');
	let tipoCambio = $state('');
	let comprobante = $state('');
	let observaciones = $state('');
	let medios = $state<Medio[]>([]);
	let importes = $state<Record<string, string>>({});
	const envio = new Envio();
	let imputacionManual = $state(false);
	let claves = 0;
	let prefijado = false;

	const pedidoInicial = Number(page.url.searchParams.get('pedido')) || null;
	let prioridad = pedidoInicial ? `p${pedidoInicial}` : null;
	const pedidos = $derived(contactoId ? await getPedidosConSaldo(Number(contactoId)) : []);
	const facturasCliente = $derived(contactoId ? await getFacturasConSaldo(Number(contactoId)) : []);
	const pendientes = $derived(cobrables(moneda === 'ARS' ? facturasCliente : [], pedidos));
	const cuentasMoneda = $derived(cuentas.filter((c) => c.activa && c.moneda === moneda));
	const conCambio = $derived(pedidos.some((pedido) => pedido.moneda !== moneda));
	const cambio = $derived(parsearNumeroDecimal(tipoCambio) ?? dolar?.venta ?? null);

	const numero = (valor: string) => parsearNumeroDecimal(valor) ?? 0;
	const total = $derived(redondearPrecio(medios.reduce((s, m) => s + numero(m.importe), 0)));
	const imputado = $derived(
		redondearPrecio(pendientes.reduce((suma, item) => suma + numero(importes[item.clave] ?? ''), 0))
	);
	const aCuenta = $derived(redondearPrecio(total - imputado));

	type Cobrable = (typeof pendientes)[number];

	function saldoEnRecibo(pedido: Cobrable) {
		if (pedido.moneda === moneda) return redondearPrecio(pedido.saldo);
		if (!cambio) return null;
		return convertirEntreMonedas(pedido.saldo, pedido.moneda, moneda, cambio);
	}

	$effect(() => {
		if (prefijado || !pedidoInicial || !pedidos.length) return;
		const pedido = pendientes.find((p) => p.clave === `p${pedidoInicial}`);
		if (!pedido || importes[pedido.clave] !== undefined) return;
		const saldo = saldoEnRecibo(pedido);
		if (saldo === null) return;
		importes[pedido.clave] = formatearDosDecimales(saldo);
		prefijado = true;
	});

	function agregar(tipo: MedioCobro, electronico = false) {
		const cuentaPorDefecto =
			tipo === 'efectivo'
				? cuentasMoneda.find((c) => c.tipo === 'caja')
				: cuentasMoneda.find((c) => c.tipo === 'banco');
		medios.push({
			clave: ++claves,
			tipo,
			importe: medios.length ? '' : imputado ? formatearDosDecimales(imputado) : '',
			cuenta_id: cuentaPorDefecto ? String(cuentaPorDefecto.id) : '',
			detalle: '',
			electronico,
			banco: '',
			numero: '',
			librador: '',
			cuit_librador: '',
			fecha_pago: fechaInput(),
			impuesto: 'ganancias',
			certificado: ''
		});
	}

	function repartirTotal() {
		const primero = prioridad ? pendientes.filter((p) => p.clave === prioridad) : [];
		const orden = [...primero, ...pendientes.filter((p) => !primero.includes(p))];
		importes = repartir(orden, total, saldoEnRecibo);
	}

	function imputarAutomatico() {
		imputacionManual = false;
		prioridad = null;
		repartirTotal();
	}

	function recortarImputacion() {
		let exceso = redondearPrecio(imputado - total);
		for (const pedido of [...pendientes].reverse()) {
			if (exceso <= 0) break;
			if (importes[pedido.clave] === undefined) continue;
			const actual = numero(importes[pedido.clave]);
			if (actual <= 0) continue;
			const quitar = Math.min(actual, exceso);
			const queda = redondearPrecio(actual - quitar);
			if (queda > 0) importes[pedido.clave] = formatearDosDecimales(queda);
			else delete importes[pedido.clave];
			exceso = redondearPrecio(exceso - quitar);
		}
	}

	function seguirCobrado() {
		if (!imputacionManual) repartirTotal();
		else if (imputado > total) recortarImputacion();
	}

	function alternarPedido(pedido: Cobrable, marcado: boolean) {
		imputacionManual = true;
		if (!marcado) {
			delete importes[pedido.clave];
			return;
		}
		const saldo = saldoEnRecibo(pedido);
		const disponible = total ? Math.max(redondearPrecio(total - imputado), 0) : saldo;
		importes[pedido.clave] =
			saldo === null ? '' : formatearDosDecimales(Math.min(saldo, disponible || saldo));
	}

	function cambiarCliente(valor: string) {
		contactoId = valor;
		importes = {};
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (envio.activo) return;
		if (!contactoId) return toast.error('Elegí el cliente');
		if (!medios.length) return toast.error('Agregá al menos un medio de cobro');
		await envio.intentar({ error: 'No se pudo registrar el recibo' }, async () => {
			const { id } = await crearRecibo({
				contacto_id: Number(contactoId),
				fecha,
				moneda,
				tipo_cambio: conCambio && cambio ? cambio : undefined,
				comprobante_externo: comprobante,
				observaciones,
				medios: medios.map((medio) => {
					const importe = numero(medio.importe);
					if (medio.tipo === 'cheque') {
						return {
							tipo: 'cheque' as const,
							importe,
							cheque: {
								electronico: medio.electronico,
								banco: medio.banco,
								numero: medio.numero,
								librador: medio.librador,
								cuit_librador: medio.cuit_librador,
								fecha_pago: medio.fecha_pago
							}
						};
					}
					if (medio.tipo === 'retencion') {
						return {
							tipo: 'retencion' as const,
							importe,
							impuesto: medio.impuesto,
							certificado: medio.certificado
						};
					}
					return {
						tipo: medio.tipo,
						importe,
						cuenta_id: Number(medio.cuenta_id),
						detalle: medio.detalle
					};
				}),
				...imputacionesDe(importes),
				...(moneda !== 'ARS' && { facturas: [] })
			});
			toast.success('Recibo registrado');
			goto(resolve(`finanzas/cobranzas/${id}`));
		});
	}
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Nuevo recibo"
		volver={{ href: '/finanzas/cobranzas', etiqueta: 'Cobranzas' }}
	/>

	<form class="flex flex-col gap-pagina" onsubmit={guardar}>
		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Cliente</h2>
				<div class="grid gap-4 md:grid-cols-4">
					<div class="md:col-span-2">
						<SelectorCliente id="recibo-cliente" valor={contactoId} alCambiar={cambiarCliente} />
					</div>
					<FormFecha label="Fecha" required asterisco={false} bind:value={fecha} />
					<FormSelect
						label="Moneda"
						bind:value={moneda}
						onchange={() => {
							medios = [];
							importes = {};
						}}
						opciones={['ARS', 'USD']}
						etiquetas={NOMBRE_MONEDA}
					/>
					{#if conCambio}
						<FormTexto
							label="Tipo de cambio (US$ 1 = $)"
							ayuda={dolar ? `Dólar BNA vendedor del ${dolar.fecha}` : undefined}
							inputmode="decimal"
							placeholder={dolar ? formatearDosDecimales(dolar.venta) : ''}
							bind:value={tipoCambio}
						/>
					{/if}
					<FormTexto
						label="Comprobante en Manager"
						ayuda="Mientras se usen los dos sistemas"
						maxlength={40}
						placeholder="Ej.: X-0001-00000456"
						bind:value={comprobante}
					/>
				</div>
			</div>
		</section>

		<section class="card">
			<div class="card-body gap-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h2 class="card-title">Medios de cobro</h2>
					<div class="flex flex-wrap gap-1">
						<button type="button" class="btn btn-sm" onclick={() => agregar('transferencia')}>
							+ Transferencia
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('cheque', true)}>
							+ E-cheq
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('cheque')}>
							+ Cheque
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('efectivo')}>
							+ Efectivo
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('tarjeta')}>
							+ Tarjeta
						</button>
						<button type="button" class="btn btn-ghost btn-sm" onclick={() => agregar('retencion')}>
							+ Retención
						</button>
					</div>
				</div>

				{#if !medios.length}
					<p
						class="rounded-box border border-dashed border-base-300 p-6 text-center text-sm text-suave"
					>
						Agregá cómo pagó el cliente. Un mismo recibo puede tener varios medios: por ejemplo una
						transferencia, dos e-cheqs y la retención de Ganancias.
					</p>
				{:else}
					<ul class="divide-y divide-base-300 rounded-box border border-base-300">
						{#each medios as medio, indice (medio.clave)}
							<li class="grid gap-3 p-3 lg:grid-cols-[8rem_10rem_1fr_auto] lg:items-end">
								<div class="flex flex-col gap-1">
									<span class="text-sm font-medium">
										{medio.tipo === 'cheque' && medio.electronico
											? 'E-cheq'
											: ETIQUETA_MEDIO[medio.tipo]}
									</span>
									{#if medio.tipo === 'cheque'}
										<label class="label gap-1 text-xs">
											<input
												type="checkbox"
												class="checkbox checkbox-xs"
												bind:checked={medio.electronico}
											/>
											Electrónico
										</label>
									{/if}
								</div>
								<FormTexto
									label={`Importe (${SIMBOLO_MONEDA[moneda]})`}
									required
									class="numero"
									inputmode="decimal"
									bind:value={medio.importe}
									oninput={(event) => {
										medio.importe = event.currentTarget.value;
										seguirCobrado();
									}}
								/>
								{#if medio.tipo === 'cheque'}
									<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
										<FormTexto label="Banco" required maxlength={80} bind:value={medio.banco} />
										<FormTexto
											label="Número"
											required
											class="font-mono"
											maxlength={30}
											bind:value={medio.numero}
										/>
										<FormFecha label="Fecha de cobro" required bind:value={medio.fecha_pago} />
										<FormTexto
											label="Librador"
											ayuda="Vacío = el cliente"
											maxlength={120}
											bind:value={medio.librador}
										/>
										<FormTexto
											label="CUIT librador"
											class="font-mono"
											maxlength={13}
											bind:value={medio.cuit_librador}
										/>
									</div>
								{:else if medio.tipo === 'retencion'}
									<div class="grid gap-3 sm:grid-cols-2">
										<FormSelect
											label="Impuesto"
											bind:value={medio.impuesto}
											opciones={IMPUESTOS_RETENCION}
											etiquetas={ETIQUETA_IMPUESTO}
										/>
										<FormTexto
											label="N° de certificado"
											maxlength={60}
											bind:value={medio.certificado}
										/>
									</div>
								{:else}
									<div class="grid gap-3 sm:grid-cols-2">
										<FormSelect
											label="Entra en"
											required
											bind:value={medio.cuenta_id}
											vacia="Seleccionar..."
										>
											{#each cuentasMoneda as cuenta (cuenta.id)}
												<option value={String(cuenta.id)}>{cuenta.nombre}</option>
											{/each}
										</FormSelect>
										<FormTexto
											label="Referencia"
											maxlength={120}
											placeholder={medio.tipo === 'tarjeta'
												? 'Ej.: Visa 3 cuotas'
												: 'Ej.: N° de operación'}
											bind:value={medio.detalle}
										/>
									</div>
								{/if}
								<button
									type="button"
									class="btn btn-square justify-self-end btn-ghost btn-sm"
									aria-label="Quitar medio"
									onclick={() => {
										medios.splice(indice, 1);
										seguirCobrado();
									}}
								>
									<Icono nombre="cerrar" />
								</button>
							</li>
						{/each}
					</ul>
					{#if !cuentasMoneda.length && medios.some( (m) => ['efectivo', 'transferencia', 'tarjeta'].includes(m.tipo) )}
						<p class="text-sm text-warning">
							No hay cuentas en {moneda === 'ARS' ? 'pesos' : 'dólares'}.
							<a class="link" href={resolve('finanzas')}>Creá una en Tesorería.</a>
						</p>
					{/if}
				{/if}
			</div>
		</section>

		<section class="card">
			<div class="card-body gap-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h2 class="card-title">Imputación</h2>
						<p class="text-sm text-suave">
							A qué pedidos o facturas se aplica. Lo que no se imputa queda a cuenta del cliente.
						</p>
					</div>
					{#if pendientes.length && total}
						<button type="button" class="btn btn-ghost btn-sm" onclick={imputarAutomatico}>
							Imputar a los más antiguos
						</button>
					{/if}
				</div>
				{#if !contactoId}
					<p class="text-sm text-suave">Elegí el cliente para ver sus pedidos con saldo.</p>
				{:else if !pendientes.length}
					<p class="text-sm text-suave">
						{facturasCliente.length && moneda !== 'ARS'
							? 'Las facturas con saldo se cobran con recibos en pesos. El recibo queda entero a cuenta.'
							: 'El cliente no tiene pedidos ni facturas con saldo. El recibo queda entero a cuenta.'}
					</p>
				{:else}
					<div class="overflow-x-auto rounded-box border border-base-300">
						<table class="table table-sm">
							<thead>
								<tr>
									<th class="w-0"></th>
									<th>Pedido o factura</th>
									<th>Estado</th>
									<th class="text-right">Total</th>
									<th class="text-right">Saldo</th>
									<th class="w-44 text-right">Imputar ({SIMBOLO_MONEDA[moneda]})</th>
								</tr>
							</thead>
							<tbody>
								{#each pendientes as pedido (pedido.clave)}
									{@const enRecibo = saldoEnRecibo(pedido)}
									<tr>
										<td>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												aria-label={`Imputar a ${pedido.numero}`}
												checked={importes[pedido.clave] !== undefined}
												onchange={(event) => alternarPedido(pedido, event.currentTarget.checked)}
											/>
										</td>
										<td>
											<a
												class="font-mono font-medium link-hover"
												href={pedido.factura
													? resolve(`finanzas/facturas/${pedido.id}`)
													: resolve(`pedidos/${pedido.id}`)}
											>
												{pedido.numero}
											</a>
											<p class="secundario">{formatearFecha(pedido.fecha)}</p>
										</td>
										<td>
											{#if pedido.estado}
												<EstadoBadge class="badge-sm" estado={pedido.estado} />
											{:else}
												<span class="badge badge-ghost badge-sm">Factura</span>
											{/if}
										</td>
										<td class="numero">{formatearMoneda(pedido.total, pedido.moneda)}</td>
										<td class="numero">
											<p class="font-medium">{formatearMoneda(pedido.saldo, pedido.moneda)}</p>
											{#if pedido.moneda !== moneda && enRecibo !== null}
												<p class="secundario">≈ {formatearMoneda(enRecibo, moneda)}</p>
											{/if}
										</td>
										<td>
											<input
												class="numero input w-full input-sm"
												inputmode="decimal"
												aria-label={`Importe imputado a ${pedido.numero}`}
												value={importes[pedido.clave] ?? ''}
												oninput={(event) => {
													imputacionManual = true;
													importes[pedido.clave] = event.currentTarget.value;
												}}
											/>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</div>
		</section>

		<section class="card">
			<div class="card-body">
				<FormTexto label="Observaciones" rows={2} maxlength={500} bind:value={observaciones} />
			</div>
		</section>

		<div
			class="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-x-6 gap-y-2 border-t border-base-300 bg-base-100/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6"
		>
			<dl class="flex flex-wrap gap-x-6 gap-y-1 text-sm">
				<div class="flex gap-2">
					<dt class="text-suave">Total</dt>
					<dd class="font-semibold tabular-nums">{formatearMoneda(total, moneda)}</dd>
				</div>
				<div class="flex gap-2">
					<dt class="text-suave">Imputado</dt>
					<dd class="tabular-nums">{formatearMoneda(imputado, moneda)}</dd>
				</div>
				<div class="flex gap-2">
					<dt class="text-suave">A cuenta</dt>
					<dd class={['tabular-nums', aCuenta < 0 && 'font-semibold text-error']}>
						{formatearMoneda(aCuenta, moneda)}
					</dd>
				</div>
			</dl>
			{#if aCuenta < -0.01}
				<p class="text-sm text-error">
					Lo imputado supera lo cobrado: bajá la imputación o usá «Imputar a los más antiguos».
				</p>
			{/if}
			<div class="flex gap-2">
				<a class="btn btn-ghost btn-sm" href={resolve('finanzas/cobranzas')}>Cancelar</a>
				<button class="btn btn-primary btn-sm" disabled={envio.activo || aCuenta < -0.01 || !total}>
					{#if envio.activo}
						<span class="loading loading-sm loading-spinner"></span>
					{/if}
					Registrar recibo
				</button>
			</div>
		</div>
	</form>
</PageLayout>
