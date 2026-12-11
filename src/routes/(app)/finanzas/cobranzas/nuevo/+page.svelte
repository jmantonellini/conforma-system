<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		EstadoBadge,
		FormFieldWrapper,
		Icono,
		PageLayout,
		SearchSelect,
		CampoFecha
	} from '$lib/ui';
	import { toast } from '$lib/ui/toast.svelte';
	import {
		crearRecibo,
		getClientes,
		getPedidosConSaldo
	} from '$lib/modulos/finanzas/cobranzas.remote';
	import { getCuentas } from '$lib/modulos/finanzas/tesoreria.remote';
	import {
		ETIQUETA_IMPUESTO,
		ETIQUETA_MEDIO,
		IMPUESTOS_RETENCION,
		type ImpuestoRetencion,
		type TipoMedio
	} from '$lib/modulos/finanzas/tipos';
	import { getDolarBNA } from '$lib/modulos/ventas/moneda.remote';
	import { mensajeError } from '$lib/utils/errores';
	import { fechaInput, formatearFecha } from '$lib/utils/fechas';
	import {
		NOMBRE_MONEDA,
		SIMBOLO_MONEDA,
		convertirEntreMonedas,
		type Moneda
	} from '$lib/utils/moneda';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '$lib/utils/precios';

	type Medio = {
		clave: number;
		tipo: TipoMedio;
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
	const clienteInicial = Number(page.url.searchParams.get('cliente')) || undefined;
	const [cuentas, dolar, clientesIniciales] = $derived(
		await Promise.all([getCuentas(), getDolarBNA(), getClientes({ incluir: clienteInicial })])
	);
	let opcionesBuscadas = $state<{ value: string; label: string }[] | null>(null);
	let fecha = $state(fechaInput());
	let moneda = $state<Moneda>('ARS');
	let tipoCambio = $state('');
	let comprobante = $state('');
	let observaciones = $state('');
	let medios = $state<Medio[]>([]);
	let importes = $state<Record<number, string>>({});
	let guardando = $state(false);
	let imputacionManual = $state(false);
	let claves = 0;
	let prefijado = false;
	let solicitud = 0;

	const pedidoInicial = Number(page.url.searchParams.get('pedido')) || null;
	let prioridad = pedidoInicial;
	const opciones = $derived(
		opcionesBuscadas ??
			clientesIniciales.map((cliente) => ({
				value: String(cliente.id),
				label: cliente.cuit ? `${cliente.razon_social} · ${cliente.cuit}` : cliente.razon_social
			}))
	);
	const pedidos = $derived(contactoId ? await getPedidosConSaldo(Number(contactoId)) : []);
	const cuentasMoneda = $derived(cuentas.filter((c) => c.activa && c.moneda === moneda));
	const conCambio = $derived(pedidos.some((pedido) => pedido.moneda !== moneda));
	const cambio = $derived(parsearNumeroDecimal(tipoCambio) ?? dolar?.venta ?? null);

	const numero = (valor: string) => parsearNumeroDecimal(valor) ?? 0;
	const total = $derived(redondearPrecio(medios.reduce((s, m) => s + numero(m.importe), 0)));
	const imputado = $derived(
		redondearPrecio(pedidos.reduce((suma, pedido) => suma + numero(importes[pedido.id] ?? ''), 0))
	);
	const aCuenta = $derived(redondearPrecio(total - imputado));

	function saldoEnRecibo(pedido: (typeof pedidos)[number]) {
		if (pedido.moneda === moneda) return redondearPrecio(pedido.saldo);
		if (!cambio) return null;
		return convertirEntreMonedas(pedido.saldo, pedido.moneda, moneda, cambio);
	}

	$effect(() => {
		if (prefijado || !pedidoInicial || !pedidos.length) return;
		const pedido = pedidos.find((p) => p.id === pedidoInicial);
		if (!pedido || importes[pedido.id] !== undefined) return;
		const saldo = saldoEnRecibo(pedido);
		if (saldo === null) return;
		importes[pedido.id] = formatearDosDecimales(saldo);
		prefijado = true;
	});

	async function buscar(termino: string) {
		const propia = ++solicitud;
		const resultado = await getClientes({ busqueda: termino });
		if (propia !== solicitud) return;
		opcionesBuscadas = resultado.map((cliente) => ({
			value: String(cliente.id),
			label: cliente.cuit ? `${cliente.razon_social} · ${cliente.cuit}` : cliente.razon_social
		}));
	}

	function agregar(tipo: TipoMedio, electronico = false) {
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

	function repartir(monto: number) {
		const primero = prioridad ? pedidos.filter((p) => p.id === prioridad) : [];
		const orden = [...primero, ...pedidos.filter((p) => !primero.includes(p))];
		let resto = redondearPrecio(monto);
		const nuevos: Record<number, string> = {};
		for (const pedido of orden) {
			const saldo = saldoEnRecibo(pedido);
			if (saldo === null || resto <= 0) continue;
			const parte = Math.min(saldo, resto);
			nuevos[pedido.id] = formatearDosDecimales(parte);
			resto = redondearPrecio(resto - parte);
		}
		importes = nuevos;
	}

	function imputarAutomatico() {
		imputacionManual = false;
		prioridad = null;
		repartir(total);
	}

	function recortarImputacion() {
		let exceso = redondearPrecio(imputado - total);
		for (const pedido of [...pedidos].reverse()) {
			if (exceso <= 0) break;
			if (importes[pedido.id] === undefined) continue;
			const actual = numero(importes[pedido.id]);
			if (actual <= 0) continue;
			const quitar = Math.min(actual, exceso);
			const queda = redondearPrecio(actual - quitar);
			if (queda > 0) importes[pedido.id] = formatearDosDecimales(queda);
			else delete importes[pedido.id];
			exceso = redondearPrecio(exceso - quitar);
		}
	}

	function seguirCobrado() {
		if (!imputacionManual) repartir(total);
		else if (imputado > total) recortarImputacion();
	}

	function alternarPedido(pedido: (typeof pedidos)[number], marcado: boolean) {
		imputacionManual = true;
		if (!marcado) {
			delete importes[pedido.id];
			return;
		}
		const saldo = saldoEnRecibo(pedido);
		const disponible = total ? Math.max(redondearPrecio(total - imputado), 0) : saldo;
		importes[pedido.id] =
			saldo === null ? '' : formatearDosDecimales(Math.min(saldo, disponible || saldo));
	}

	function cambiarCliente(valor: string) {
		contactoId = valor;
		importes = {};
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		if (!contactoId) return toast.error('Elegí el cliente');
		if (!medios.length) return toast.error('Agregá al menos un medio de cobro');
		guardando = true;
		try {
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
				imputaciones: Object.entries(importes)
					.map(([pedido, valor]) => ({ pedido_id: Number(pedido), importe: numero(valor) }))
					.filter((imputacion) => imputacion.importe > 0)
			});
			toast.success('Recibo registrado');
			goto(resolve(`/finanzas/cobranzas/${id}`));
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo registrar el recibo'));
		} finally {
			guardando = false;
		}
	}
</script>

<PageLayout>
	<header>
		<a class="link text-sm text-base-content/60 link-hover" href={resolve('/finanzas/cobranzas')}>
			← Cobranzas
		</a>
		<h1 class="text-2xl font-semibold tracking-tight">Nuevo recibo</h1>
	</header>

	<form class="flex flex-col gap-4 sm:gap-6" onsubmit={guardar}>
		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Cliente</h2>
				<div class="grid gap-4 md:grid-cols-4">
					<div class="md:col-span-2">
						<SearchSelect
							id="recibo-cliente"
							label="Cliente"
							placeholder="Buscar cliente..."
							options={opciones}
							field={{ value: () => contactoId, set: cambiarCliente }}
							onChange={cambiarCliente}
							onSearch={buscar}
						/>
					</div>
					<FormFieldWrapper label="Fecha" id="recibo-fecha">
						<CampoFecha id="recibo-fecha" required bind:value={fecha} />
					</FormFieldWrapper>
					<FormFieldWrapper label="Moneda" id="recibo-moneda">
						<select
							id="recibo-moneda"
							class="select"
							bind:value={moneda}
							onchange={() => {
								medios = [];
								importes = {};
							}}
						>
							<option value="ARS">{NOMBRE_MONEDA.ARS}</option>
							<option value="USD">{NOMBRE_MONEDA.USD}</option>
						</select>
					</FormFieldWrapper>
					{#if conCambio}
						<FormFieldWrapper
							label="Tipo de cambio (US$ 1 = $)"
							id="recibo-cambio"
							ayuda={dolar ? `Dólar BNA vendedor del ${dolar.fecha}` : undefined}
						>
							<input
								id="recibo-cambio"
								class="input"
								inputmode="decimal"
								placeholder={dolar ? formatearDosDecimales(dolar.venta) : ''}
								bind:value={tipoCambio}
							/>
						</FormFieldWrapper>
					{/if}
					<FormFieldWrapper
						label="Comprobante en Manager"
						id="recibo-externo"
						ayuda="Mientras se usen los dos sistemas"
					>
						<input
							id="recibo-externo"
							class="input"
							maxlength="40"
							placeholder="Ej.: X-0001-00000456"
							bind:value={comprobante}
						/>
					</FormFieldWrapper>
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
						class="rounded-box border border-dashed border-base-300 p-6 text-center text-sm text-base-content/60"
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
								<FormFieldWrapper
									label={`Importe (${SIMBOLO_MONEDA[moneda]})`}
									id={`medio-importe-${medio.clave}`}
									required
								>
									<input
										id={`medio-importe-${medio.clave}`}
										class="numero input"
										inputmode="decimal"
										required
										bind:value={medio.importe}
										oninput={(event) => {
											medio.importe = event.currentTarget.value;
											seguirCobrado();
										}}
									/>
								</FormFieldWrapper>
								{#if medio.tipo === 'cheque'}
									<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
										<FormFieldWrapper label="Banco" id={`medio-banco-${medio.clave}`} required>
											<input
												id={`medio-banco-${medio.clave}`}
												class="input"
												required
												maxlength="80"
												bind:value={medio.banco}
											/>
										</FormFieldWrapper>
										<FormFieldWrapper label="Número" id={`medio-numero-${medio.clave}`} required>
											<input
												id={`medio-numero-${medio.clave}`}
												class="input font-mono"
												required
												maxlength="30"
												bind:value={medio.numero}
											/>
										</FormFieldWrapper>
										<FormFieldWrapper
											label="Fecha de cobro"
											id={`medio-fecha-${medio.clave}`}
											required
										>
											<CampoFecha
												id={`medio-fecha-${medio.clave}`}
												required
												bind:value={medio.fecha_pago}
											/>
										</FormFieldWrapper>
										<FormFieldWrapper
											label="Librador"
											id={`medio-librador-${medio.clave}`}
											ayuda="Vacío = el cliente"
										>
											<input
												id={`medio-librador-${medio.clave}`}
												class="input"
												maxlength="120"
												bind:value={medio.librador}
											/>
										</FormFieldWrapper>
										<FormFieldWrapper label="CUIT librador" id={`medio-cuit-${medio.clave}`}>
											<input
												id={`medio-cuit-${medio.clave}`}
												class="input font-mono"
												maxlength="13"
												bind:value={medio.cuit_librador}
											/>
										</FormFieldWrapper>
									</div>
								{:else if medio.tipo === 'retencion'}
									<div class="grid gap-3 sm:grid-cols-2">
										<FormFieldWrapper label="Impuesto" id={`medio-impuesto-${medio.clave}`}>
											<select
												id={`medio-impuesto-${medio.clave}`}
												class="select"
												bind:value={medio.impuesto}
											>
												{#each IMPUESTOS_RETENCION as impuesto (impuesto)}
													<option value={impuesto}>{ETIQUETA_IMPUESTO[impuesto]}</option>
												{/each}
											</select>
										</FormFieldWrapper>
										<FormFieldWrapper
											label="N° de certificado"
											id={`medio-certificado-${medio.clave}`}
										>
											<input
												id={`medio-certificado-${medio.clave}`}
												class="input"
												maxlength="60"
												bind:value={medio.certificado}
											/>
										</FormFieldWrapper>
									</div>
								{:else}
									<div class="grid gap-3 sm:grid-cols-2">
										<FormFieldWrapper label="Entra en" id={`medio-cuenta-${medio.clave}`} required>
											<select
												id={`medio-cuenta-${medio.clave}`}
												class="select"
												required
												bind:value={medio.cuenta_id}
											>
												<option value="">Seleccionar...</option>
												{#each cuentasMoneda as cuenta (cuenta.id)}
													<option value={String(cuenta.id)}>{cuenta.nombre}</option>
												{/each}
											</select>
										</FormFieldWrapper>
										<FormFieldWrapper label="Referencia" id={`medio-detalle-${medio.clave}`}>
											<input
												id={`medio-detalle-${medio.clave}`}
												class="input"
												maxlength="120"
												placeholder={medio.tipo === 'tarjeta'
													? 'Ej.: Visa 3 cuotas'
													: 'Ej.: N° de operación'}
												bind:value={medio.detalle}
											/>
										</FormFieldWrapper>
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
							<a class="link" href={resolve('/finanzas')}>Creá una en Tesorería.</a>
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
						<p class="text-sm text-base-content/60">
							A qué pedidos se aplica. Lo que no se imputa queda a cuenta del cliente.
						</p>
					</div>
					{#if pedidos.length && total}
						<button type="button" class="btn btn-ghost btn-sm" onclick={imputarAutomatico}>
							Imputar a los más antiguos
						</button>
					{/if}
				</div>
				{#if !contactoId}
					<p class="text-sm text-base-content/60">
						Elegí el cliente para ver sus pedidos con saldo.
					</p>
				{:else if !pedidos.length}
					<p class="text-sm text-base-content/60">
						El cliente no tiene pedidos con saldo. El recibo queda entero a cuenta.
					</p>
				{:else}
					<div class="overflow-x-auto rounded-box border border-base-300">
						<table class="table table-sm">
							<thead>
								<tr>
									<th class="w-0"></th>
									<th>Pedido</th>
									<th>Estado</th>
									<th class="text-right">Total</th>
									<th class="text-right">Saldo</th>
									<th class="w-44 text-right">Imputar ({SIMBOLO_MONEDA[moneda]})</th>
								</tr>
							</thead>
							<tbody>
								{#each pedidos as pedido (pedido.id)}
									{@const enRecibo = saldoEnRecibo(pedido)}
									<tr>
										<td>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												aria-label={`Imputar a ${pedido.numero}`}
												checked={importes[pedido.id] !== undefined}
												onchange={(event) => alternarPedido(pedido, event.currentTarget.checked)}
											/>
										</td>
										<td>
											<a
												class="font-mono font-medium link-hover"
												href={resolve(`/pedidos/${pedido.id}`)}
											>
												{pedido.numero}
											</a>
											<p class="secundario">{formatearFecha(pedido.fecha)}</p>
										</td>
										<td><EstadoBadge class="badge-sm" estado={pedido.estado} /></td>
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
												value={importes[pedido.id] ?? ''}
												oninput={(event) => {
													imputacionManual = true;
													importes[pedido.id] = event.currentTarget.value;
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
				<FormFieldWrapper label="Observaciones" id="recibo-observaciones">
					<textarea
						id="recibo-observaciones"
						class="textarea"
						rows="2"
						maxlength="500"
						bind:value={observaciones}></textarea>
				</FormFieldWrapper>
			</div>
		</section>

		<div
			class="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-x-6 gap-y-2 border-t border-base-300 bg-base-100/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6"
		>
			<dl class="flex flex-wrap gap-x-6 gap-y-1 text-sm">
				<div class="flex gap-2">
					<dt class="text-base-content/60">Total</dt>
					<dd class="font-semibold tabular-nums">{formatearMoneda(total, moneda)}</dd>
				</div>
				<div class="flex gap-2">
					<dt class="text-base-content/60">Imputado</dt>
					<dd class="tabular-nums">{formatearMoneda(imputado, moneda)}</dd>
				</div>
				<div class="flex gap-2">
					<dt class="text-base-content/60">A cuenta</dt>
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
				<a class="btn btn-ghost btn-sm" href={resolve('/finanzas/cobranzas')}>Cancelar</a>
				<button class="btn btn-primary btn-sm" disabled={guardando || aCuenta < -0.01 || !total}>
					{#if guardando}<span class="loading loading-sm loading-spinner"></span>{/if}
					Registrar recibo
				</button>
			</div>
		</div>
	</form>
</PageLayout>
