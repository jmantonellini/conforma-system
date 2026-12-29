<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FormFieldWrapper, Icono, PageLayout, CampoFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import NumeroChequePropio from '#lib/modulos/finanzas/componentes/NumeroChequePropio.svelte';
	import SelectorProveedor from '#lib/modulos/finanzas/componentes/SelectorProveedor.svelte';
	import { getComprobantesPendientes } from '#lib/modulos/finanzas/compras.remote.ts';
	import {
		calcularRetencion,
		crearOrdenPago,
		getChequesEnCartera
	} from '#lib/modulos/finanzas/pagos.remote.ts';
	import { getCuentas } from '#lib/modulos/finanzas/tesoreria.remote.ts';
	import { ETIQUETA_MEDIO_PAGO, esNotaCredito } from '#lib/modulos/finanzas/tipos.ts';
	import { fechaInput, formatearFecha } from '#lib/utils/fechas.ts';
	import { NOMBRE_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';

	type Medio = {
		clave: number;
		tipo: 'efectivo' | 'transferencia' | 'cheque_tercero' | 'cheque_propio';
		importe: string;
		cuenta_id: string;
		cheque_id: string;
		numero: string;
		fecha_pago: string;
		electronico: boolean;
		detalle: string;
	};

	let proveedorId = $state(page.url.searchParams.get('proveedor') ?? '');
	let fecha = $state(fechaInput());
	let moneda = $state<Moneda>('ARS');
	let importes = $state<Record<number, string>>({});
	let medios = $state<Medio[]>([]);
	let retener = $state(true);
	let observaciones = $state('');
	let guardando = $state(false);
	let claves = 0;
	const comprobanteInicial = Number(page.url.searchParams.get('comprobante')) || null;
	const [cuentas, cartera] = $derived(
		await Promise.all([getCuentas(), getChequesEnCartera(moneda)])
	);
	const pendientes = $derived(
		proveedorId
			? (await getComprobantesPendientes(Number(proveedorId))).filter((c) => c.moneda === moneda)
			: []
	);
	const numero = (valor: string) => parsearNumeroDecimal(valor) ?? 0;
	const imputaciones = $derived(
		pendientes
			.filter((c) => numero(importes[c.id] ?? '') > 0)
			.map((c) => ({ comprobante_id: c.id, importe: numero(importes[c.id]) }))
	);
	const neto = $derived(
		redondearPrecio(
			pendientes.reduce((suma, c) => {
				const valor = numero(importes[c.id] ?? '');
				return suma + (esNotaCredito(c.tipo) ? -valor : valor);
			}, 0)
		)
	);
	const retencion = $derived(
		proveedorId && imputaciones.length && moneda === 'ARS'
			? await calcularRetencion({ proveedor_id: Number(proveedorId), fecha, imputaciones })
			: null
	);
	const retenido = $derived(retener && retencion ? retencion.importe : 0);
	const aPagar = $derived(redondearPrecio(neto - retenido));
	const importeMedio = (medio: Medio) =>
		medio.tipo === 'cheque_tercero'
			? (cartera.find((c) => String(c.id) === medio.cheque_id)?.importe ?? 0)
			: numero(medio.importe);
	const pagado = $derived(redondearPrecio(medios.reduce((s, m) => s + importeMedio(m), 0)));
	const diferencia = $derived(redondearPrecio(pagado - aPagar));
	const bancos = $derived(
		cuentas.filter((c) => c.activa && c.tipo === 'banco' && c.moneda === moneda)
	);
	const cuentasMoneda = $derived(cuentas.filter((c) => c.activa && c.moneda === moneda));
	const chequesUsados = $derived(new Set(medios.map((m) => m.cheque_id).filter(Boolean)));

	$effect(() => {
		if (!comprobanteInicial || !pendientes.length) return;
		const comprobante = pendientes.find((c) => c.id === comprobanteInicial);
		if (comprobante && importes[comprobante.id] === undefined) {
			importes[comprobante.id] = formatearDosDecimales(comprobante.saldo);
		}
	});

	function cambiarProveedor(valor: string) {
		proveedorId = valor;
		importes = {};
	}

	function alternar(comprobante: (typeof pendientes)[number], marcado: boolean) {
		if (marcado) importes[comprobante.id] = formatearDosDecimales(comprobante.saldo);
		else delete importes[comprobante.id];
	}

	function agregar(tipo: Medio['tipo'], electronico = false) {
		const restante = Math.max(-diferencia, 0);
		const cuenta = tipo === 'efectivo' ? cuentasMoneda.find((c) => c.tipo === 'caja') : bancos[0];
		medios.push({
			clave: ++claves,
			tipo,
			importe: tipo === 'cheque_tercero' || !restante ? '' : formatearDosDecimales(restante),
			cuenta_id: cuenta ? String(cuenta.id) : '',
			cheque_id: '',
			numero: '',
			fecha_pago: fechaInput(),
			electronico,
			detalle: ''
		});
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		if (!proveedorId) return toast.error('Elegí el proveedor');
		await intentar(
			{ error: 'No se pudo registrar el pago', pendiente: (activo) => (guardando = activo) },
			async () => {
				const { id } = await crearOrdenPago({
					proveedor_id: Number(proveedorId),
					fecha,
					moneda,
					imputaciones,
					retener,
					observaciones,
					medios: medios.map((medio) => {
						if (medio.tipo === 'cheque_tercero') {
							return { tipo: 'cheque_tercero' as const, cheque_id: Number(medio.cheque_id) };
						}
						if (medio.tipo === 'cheque_propio') {
							return {
								tipo: 'cheque_propio' as const,
								importe: numero(medio.importe),
								cuenta_id: Number(medio.cuenta_id),
								numero: medio.numero,
								fecha_pago: medio.fecha_pago,
								electronico: medio.electronico
							};
						}
						return {
							tipo: medio.tipo,
							importe: numero(medio.importe),
							cuenta_id: Number(medio.cuenta_id),
							detalle: medio.detalle
						};
					})
				});
				toast.success('Orden de pago registrada');
				goto(resolve(`finanzas/pagos/${id}`));
			}
		);
	}
</script>

<PageLayout>
	<header>
		<a class="link text-sm text-suave link-hover" href={resolve('finanzas/pagos')}>← Pagos</a>
		<h1 class="titulo-pagina">Nueva orden de pago</h1>
	</header>

	<form class="flex flex-col gap-pagina" onsubmit={guardar}>
		<section class="card">
			<div class="card-body">
				<h2 class="card-title">Proveedor</h2>
				<div class="grid gap-4 md:grid-cols-4">
					<div class="md:col-span-2">
						<SelectorProveedor bind:valor={proveedorId} alCambiar={cambiarProveedor} />
					</div>
					<FormFieldWrapper label="Fecha" id="pago-fecha">
						<CampoFecha id="pago-fecha" required bind:value={fecha} />
					</FormFieldWrapper>
					<FormFieldWrapper label="Moneda" id="pago-moneda">
						<select
							id="pago-moneda"
							class="select"
							bind:value={moneda}
							onchange={() => {
								importes = {};
								medios = [];
							}}
						>
							<option value="ARS">{NOMBRE_MONEDA.ARS}</option>
							<option value="USD">{NOMBRE_MONEDA.USD}</option>
						</select>
					</FormFieldWrapper>
				</div>
			</div>
		</section>

		<section class="card">
			<div class="card-body gap-4">
				<div>
					<h2 class="card-title">Comprobantes a pagar</h2>
					<p class="text-sm text-suave">
						Las notas de crédito restan. Si no imputás nada, el pago queda como anticipo.
					</p>
				</div>
				{#if !proveedorId}
					<p class="text-sm text-suave">Elegí el proveedor para ver lo que se le debe.</p>
				{:else if !pendientes.length}
					<p class="text-sm text-suave">
						No hay comprobantes pendientes en {moneda === 'ARS' ? 'pesos' : 'dólares'}.
						<a class="link" href={resolve(`finanzas/compras/nuevo?proveedor=${proveedorId}`)}>
							Cargar uno
						</a>
					</p>
				{:else}
					<div class="overflow-x-auto rounded-box border border-base-300">
						<table class="table table-sm">
							<thead>
								<tr>
									<th class="w-0"></th>
									<th>Comprobante</th>
									<th>Vencimiento</th>
									<th class="text-right">Total</th>
									<th class="text-right">Saldo</th>
									<th class="w-44 text-right">A pagar</th>
								</tr>
							</thead>
							<tbody>
								{#each pendientes as comprobante (comprobante.id)}
									<tr>
										<td>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												aria-label={`Pagar ${comprobante.codigo}`}
												checked={importes[comprobante.id] !== undefined}
												onchange={(event) => alternar(comprobante, event.currentTarget.checked)}
											/>
										</td>
										<td>
											<a
												class="font-mono link-hover"
												href={resolve(`finanzas/compras/${comprobante.id}`)}
											>
												{comprobante.codigo}
											</a>
											<p class="secundario">
												{formatearFecha(comprobante.fecha)}
												{#if esNotaCredito(comprobante.tipo)}<span
														class="badge badge-soft badge-xs badge-success"
													>
														Crédito
													</span>{/if}
											</p>
										</td>
										<td class="text-sm text-suave">
											{comprobante.fecha_vencimiento
												? formatearFecha(comprobante.fecha_vencimiento)
												: ''}
										</td>
										<td class="numero">{formatearMoneda(comprobante.total, comprobante.moneda)}</td>
										<td class="numero font-medium">
											{formatearMoneda(comprobante.saldo, comprobante.moneda)}
										</td>
										<td>
											<input
												class="numero input w-full input-sm"
												inputmode="decimal"
												aria-label={`Importe a pagar de ${comprobante.codigo}`}
												value={importes[comprobante.id] ?? ''}
												oninput={(event) => (importes[comprobante.id] = event.currentTarget.value)}
											/>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				{#if retencion}
					<div
						class={[
							'flex flex-wrap items-start justify-between gap-3 rounded-box border p-4',
							retencion.importe ? 'border-info/40 bg-info/5' : 'border-base-300'
						]}
					>
						<div class="text-sm">
							<p class="font-medium">
								Retención de Ganancias
								{#if retencion.regimen}<span class="font-normal text-suave">
										· régimen {retencion.regimen.codigo}
										{retencion.regimen.descripcion}
									</span>{/if}
							</p>
							<p class="text-suave">
								Base de este pago {formatearMoneda(retencion.base, 'ARS')} · pagos del mes
								{formatearMoneda(retencion.acumulado, 'ARS')} · ya retenido
								{formatearMoneda(retencion.retenido, 'ARS')}
							</p>
							{#if retencion.motivo}<p class="text-suave">{retencion.motivo}</p>{/if}
						</div>
						<div class="flex items-center gap-3">
							<span class="text-lg font-semibold tabular-nums">
								{formatearMoneda(retencion.importe, 'ARS')}
							</span>
							{#if retencion.importe}
								<label class="label gap-2 text-sm">
									<input type="checkbox" class="toggle toggle-sm" bind:checked={retener} />
									Retener
								</label>
							{/if}
						</div>
					</div>
				{/if}
			</div>
		</section>

		<section class="card">
			<div class="card-body gap-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h2 class="card-title">Cómo se paga</h2>
					<div class="flex flex-wrap gap-1">
						<button type="button" class="btn btn-sm" onclick={() => agregar('transferencia')}>
							+ Transferencia
						</button>
						<button
							type="button"
							class="btn btn-sm"
							disabled={!cartera.length}
							onclick={() => agregar('cheque_tercero')}
						>
							+ Cheque de cartera
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('cheque_propio', true)}>
							+ E-cheq propio
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('cheque_propio')}>
							+ Cheque propio
						</button>
						<button type="button" class="btn btn-sm" onclick={() => agregar('efectivo')}>
							+ Efectivo
						</button>
					</div>
				</div>
				{#if medios.length}
					<ul class="divide-y divide-base-300 rounded-box border border-base-300">
						{#each medios as medio, indice (medio.clave)}
							<li class="grid gap-3 p-3 lg:grid-cols-[9rem_1fr_auto] lg:items-end">
								<span class="text-sm font-medium lg:pb-2">
									{medio.tipo === 'cheque_propio' && medio.electronico
										? 'E-cheq propio'
										: ETIQUETA_MEDIO_PAGO[medio.tipo]}
								</span>
								{#if medio.tipo === 'cheque_tercero'}
									<FormFieldWrapper label="Cheque" id={`medio-cheque-${medio.clave}`} required>
										<select
											id={`medio-cheque-${medio.clave}`}
											class="select"
											required
											bind:value={medio.cheque_id}
										>
											<option value="">Elegir de la cartera...</option>
											{#each cartera.filter((c) => !chequesUsados.has(String(c.id)) || String(c.id) === medio.cheque_id) as cheque (cheque.id)}
												<option value={String(cheque.id)}>
													{formatearFecha(cheque.fecha_pago)} · {cheque.banco}
													{cheque.numero} · {formatearMoneda(cheque.importe, moneda)} · {cheque.cliente ??
														cheque.librador ??
														''}
												</option>
											{/each}
										</select>
									</FormFieldWrapper>
								{:else}
									<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
										<FormFieldWrapper label="Importe" id={`medio-importe-${medio.clave}`} required>
											<input
												id={`medio-importe-${medio.clave}`}
												class="numero input"
												inputmode="decimal"
												required
												bind:value={medio.importe}
											/>
										</FormFieldWrapper>
										<FormFieldWrapper
											label={medio.tipo === 'efectivo' ? 'Sale de' : 'Cuenta'}
											id={`medio-cuenta-${medio.clave}`}
											required
										>
											<select
												id={`medio-cuenta-${medio.clave}`}
												class="select"
												required
												bind:value={medio.cuenta_id}
											>
												<option value="">Seleccionar...</option>
												{#each medio.tipo === 'cheque_propio' ? bancos : cuentasMoneda as cuenta (cuenta.id)}
													<option value={String(cuenta.id)}>{cuenta.nombre}</option>
												{/each}
											</select>
										</FormFieldWrapper>
										{#if medio.tipo === 'cheque_propio'}
											<NumeroChequePropio
												id={`medio-numero-${medio.clave}`}
												cuentaId={Number(medio.cuenta_id) || undefined}
												electronico={medio.electronico}
												excluir={medios
													.filter(
														(otro) =>
															otro !== medio &&
															otro.tipo === 'cheque_propio' &&
															otro.cuenta_id === medio.cuenta_id &&
															otro.numero
													)
													.map((otro) => otro.numero)}
												bind:value={medio.numero}
											/>
											<FormFieldWrapper
												label="Fecha de pago"
												id={`medio-fecha-${medio.clave}`}
												required
											>
												<CampoFecha
													id={`medio-fecha-${medio.clave}`}
													required
													bind:value={medio.fecha_pago}
												/>
											</FormFieldWrapper>
										{:else}
											<FormFieldWrapper label="Referencia" id={`medio-detalle-${medio.clave}`}>
												<input
													id={`medio-detalle-${medio.clave}`}
													class="input"
													maxlength="120"
													bind:value={medio.detalle}
												/>
											</FormFieldWrapper>
										{/if}
									</div>
								{/if}
								<button
									type="button"
									class="btn btn-square justify-self-end btn-ghost btn-sm"
									aria-label="Quitar medio"
									onclick={() => medios.splice(indice, 1)}
								>
									<Icono nombre="cerrar" />
								</button>
							</li>
						{/each}
					</ul>
				{:else}
					<p
						class="rounded-box border border-dashed border-base-300 p-6 text-center text-sm text-suave"
					>
						Agregá con qué se paga. Podés combinar transferencias, cheques de la cartera y cheques
						propios.
					</p>
				{/if}
				<FormFieldWrapper label="Observaciones" id="pago-observaciones">
					<textarea
						id="pago-observaciones"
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
					<dt class="text-suave">Imputado</dt>
					<dd class="tabular-nums">{formatearMoneda(neto, moneda)}</dd>
				</div>
				{#if retenido}
					<div class="flex gap-2">
						<dt class="text-suave">Retención</dt>
						<dd class="tabular-nums">− {formatearMoneda(retenido, moneda)}</dd>
					</div>
				{/if}
				<div class="flex gap-2">
					<dt class="text-suave">A pagar</dt>
					<dd class="font-semibold tabular-nums">{formatearMoneda(aPagar, moneda)}</dd>
				</div>
				<div class="flex gap-2">
					<dt class="text-suave">{diferencia < 0 ? 'Falta' : 'Anticipo'}</dt>
					<dd class={['tabular-nums', diferencia < -0.01 && 'font-semibold text-error']}>
						{formatearMoneda(Math.abs(diferencia), moneda)}
					</dd>
				</div>
			</dl>
			<div class="flex gap-2">
				<a class="btn btn-ghost btn-sm" href={resolve('finanzas/pagos')}>Cancelar</a>
				<button
					class="btn btn-primary btn-sm"
					disabled={guardando || diferencia < -0.01 || (!pagado && !retenido)}
				>
					{#if guardando}<span class="loading loading-sm loading-spinner"></span>{/if}
					Registrar pago
				</button>
			</div>
		</div>
	</form>
</PageLayout>
