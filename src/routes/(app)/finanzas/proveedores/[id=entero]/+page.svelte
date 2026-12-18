<script lang="ts">
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import { resolve } from '$app/paths';
	import {
		Can,
		FormFieldWrapper,
		Icono,
		Modal,
		PageLayout,
		Seccion,
		Table,
		deRuta
	} from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import {
		getCuentaProveedor,
		getRegimenes,
		guardarDatosFiscales
	} from '#lib/modulos/finanzas/compras.remote.ts';
	import {
		CATEGORIAS_COMPRA,
		CONDICIONES_IVA,
		ETIQUETA_CATEGORIA,
		ETIQUETA_CONDICION_IVA,
		esNotaCredito,
		type CategoriaCompra,
		type CondicionIva
	} from '#lib/modulos/finanzas/tipos.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { diasHasta, formatearFecha } from '#lib/utils/fechas.ts';
	import type { Moneda } from '#lib/utils/moneda.ts';
	import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/proveedores/[id=entero]', ({ id }) => id);
	const id = $derived(idRuta());
	const [cuenta, regimenes] = $derived(await Promise.all([getCuentaProveedor(id), getRegimenes()]));
	const proveedor = $derived(cuenta.proveedor);

	const saldos = $derived(
		(['ARS', 'USD'] as Moneda[])
			.map((moneda) => {
				const deuda = cuenta.pendientes
					.filter((c) => c.moneda === moneda)
					.reduce((s, c) => s + (esNotaCredito(c.tipo) ? -c.saldo : c.saldo), 0);
				const anticipo = cuenta.anticipos
					.filter((a) => a.moneda === moneda)
					.reduce((s, a) => s + a.saldo, 0);
				return {
					moneda,
					deuda: redondearPrecio(deuda),
					anticipo: redondearPrecio(anticipo)
				};
			})
			.filter((s) => s.deuda || s.anticipo)
	);

	const regimen = $derived(regimenes.find((r) => r.codigo === proveedor.regimen_ganancias));
	let editando = $state(false);
	let guardando = $state(false);
	let condicion = $state<CondicionIva>('responsable_inscripto');
	let regimenCodigo = $state('');
	let excluido = $state(false);
	let cbu = $state('');
	let alias = $state('');
	let plazo = $state('');
	let categoria = $state<CategoriaCompra | ''>('');

	function editar() {
		condicion = proveedor.condicion_iva;
		regimenCodigo = proveedor.regimen_ganancias ?? '';
		excluido = proveedor.excluido_ganancias;
		cbu = proveedor.cbu ?? '';
		alias = proveedor.alias ?? '';
		plazo = proveedor.plazo_pago_dias === null ? '' : String(proveedor.plazo_pago_dias);
		categoria = proveedor.categoria_gasto ?? '';
		editando = true;
	}

	async function guardar() {
		if (guardando) return;
		guardando = true;
		try {
			await guardarDatosFiscales({
				id: proveedor.id,
				condicion_iva: condicion,
				regimen_ganancias: regimenCodigo,
				excluido_ganancias: excluido,
				cbu,
				alias,
				plazo_pago_dias: plazo.trim() ? Number(plazo) : null,
				categoria_gasto: categoria || null
			});
			toast.success('Datos actualizados');
			editando = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar'));
		} finally {
			guardando = false;
		}
	}
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<a class="link text-sm text-suave link-hover" href={resolve('finanzas/proveedores')}>
				← Saldos de proveedores
			</a>
			<h1 class="titulo-pagina">
				<EditarContacto id={proveedor.contacto_id}>{proveedor.razon_social}</EditarContacto>
			</h1>
			<p class="text-sm text-suave">
				{#if proveedor.cuit}CUIT <span class="font-mono">{proveedor.cuit}</span> ·{/if}
				{ETIQUETA_CONDICION_IVA[proveedor.condicion_iva]}
				{#if proveedor.telefono}· {proveedor.telefono}{/if}
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<Can modulo="finanzas" accion="create">
				<a class="btn btn-sm" href={resolve(`finanzas/compras/nuevo?proveedor=${proveedor.id}`)}>
					Cargar comprobante
				</a>
				<a
					class="btn btn-primary btn-sm"
					href={resolve(`finanzas/pagos/nueva?proveedor=${proveedor.id}`)}
				>
					<Icono nombre="mas_simple" /> Orden de pago
				</a>
			</Can>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		{#each saldos as saldo (saldo.moneda)}
			<article class="flex flex-col gap-1 seccion">
				<span class="text-sm text-suave">
					Le debemos en {saldo.moneda === 'ARS' ? 'pesos' : 'dólares'}
				</span>
				<span class="text-2xl font-semibold tabular-nums">
					{formatearMoneda(saldo.deuda - saldo.anticipo, saldo.moneda)}
				</span>
				{#if saldo.anticipo}
					<span class="text-xs text-suave">
						Anticipos sin aplicar {formatearMoneda(saldo.anticipo, saldo.moneda)}
					</span>
				{/if}
			</article>
		{:else}
			<article class="col-span-2 flex flex-col gap-1 seccion">
				<span class="text-sm text-suave">Saldo</span>
				<span class="text-2xl font-semibold">Al día</span>
			</article>
		{/each}
		<article class="col-span-2 flex flex-col gap-1 seccion">
			<div class="flex items-start justify-between gap-2">
				<span class="text-sm text-suave">Datos para pagarle</span>
				<Can modulo="finanzas" accion="edit">
					<button class="btn btn-ghost btn-xs" onclick={editar}>Editar</button>
				</Can>
			</div>
			<p class="text-sm">
				Ganancias:
				{#if proveedor.excluido_ganancias}
					<strong>excluido (no se retiene)</strong>
				{:else if regimen}
					<strong>{regimen.codigo} · {regimen.descripcion}</strong>
				{:else}
					<strong>sin retención</strong>
				{/if}
			</p>
			<p class="text-sm">
				Plazo de pago:
				<strong>
					{proveedor.plazo_pago_dias === null
						? 'sin definir'
						: proveedor.plazo_pago_dias
							? `${proveedor.plazo_pago_dias} días`
							: 'contado'}
				</strong>
				{#if proveedor.categoria_gasto}
					· Categoría: <strong>{ETIQUETA_CATEGORIA[proveedor.categoria_gasto]}</strong>
				{/if}
			</p>
			{#if proveedor.cbu || proveedor.alias}
				<p class="text-sm">
					{#if proveedor.cbu}CBU <span class="font-mono">{proveedor.cbu}</span>{/if}
					{#if proveedor.alias}· Alias {proveedor.alias}{/if}
				</p>
			{/if}
		</article>
	</section>

	<Seccion titulo="Comprobantes pendientes">
		<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
			<Table data={cuenta.pendientes} emptyMessage="No hay comprobantes pendientes">
				{#snippet header()}
					<th>Comprobante</th>
					<th>Fecha</th>
					<th>Vencimiento</th>
					<th class="text-right">Total</th>
					<th class="text-right">Saldo</th>
				{/snippet}
				{#snippet row(comprobante)}
					<td>
						<a class="enlace-fila font-mono" href={resolve(`finanzas/compras/${comprobante.id}`)}>
							{comprobante.codigo}
						</a>
					</td>
					<td class="text-suave">{formatearFecha(comprobante.fecha)}</td>
					<td
						class={comprobante.fecha_vencimiento && diasHasta(comprobante.fecha_vencimiento) < 0
							? 'text-error'
							: 'text-suave'}
					>
						{comprobante.fecha_vencimiento ? formatearFecha(comprobante.fecha_vencimiento) : ''}
					</td>
					<td class="numero">{formatearMoneda(comprobante.total, comprobante.moneda)}</td>
					<td class="numero font-medium">
						{esNotaCredito(comprobante.tipo) ? '−' : ''}{formatearMoneda(
							comprobante.saldo,
							comprobante.moneda
						)}
					</td>
				{/snippet}
			</Table>
		</div>
	</Seccion>

	<div class="grid items-start gap-pagina xl:grid-cols-2">
		<Seccion titulo="Últimos comprobantes">
			<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
				<Table data={cuenta.comprobantes} emptyMessage="Sin comprobantes">
					{#snippet header()}
						<th>Comprobante</th>
						<th>Fecha</th>
						<th class="text-right">Total</th>
					{/snippet}
					{#snippet row(comprobante)}
						<td>
							<a class="enlace-fila font-mono" href={resolve(`finanzas/compras/${comprobante.id}`)}>
								{comprobante.codigo}
							</a>
							{#if comprobante.anulado}
								<span class="badge badge-soft badge-xs badge-error">Anulado</span>
							{/if}
						</td>
						<td class="text-suave">{formatearFecha(comprobante.fecha)}</td>
						<td class="numero">{formatearMoneda(comprobante.total, comprobante.moneda)}</td>
					{/snippet}
				</Table>
			</div>
		</Seccion>
		<Seccion titulo="Pagos">
			<div class="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5">
				<Table data={cuenta.pagos} emptyMessage="Sin pagos">
					{#snippet header()}
						<th>Orden</th>
						<th>Fecha</th>
						<th class="text-right">Total</th>
					{/snippet}
					{#snippet row(pago)}
						<td>
							<a class="enlace-fila font-mono" href={resolve(`finanzas/pagos/${pago.id}`)}>
								{pago.codigo}
							</a>
							{#if pago.anulado}
								<span class="badge badge-soft badge-xs badge-error">Anulada</span>
							{/if}
						</td>
						<td class="text-suave">{formatearFecha(pago.fecha)}</td>
						<td class={['numero', pago.anulado && 'line-through opacity-50']}>
							{formatearMoneda(pago.total, pago.moneda)}
						</td>
					{/snippet}
				</Table>
			</div>
		</Seccion>
	</div>
</PageLayout>

<Modal
	bind:open={editando}
	titulo="Datos para pagarle"
	accion={{ etiqueta: 'Guardar', onclick: guardar, pendiente: guardando }}
>
	<FormFieldWrapper label="Condición frente al IVA" id="fiscal-condicion">
		<select id="fiscal-condicion" class="select" bind:value={condicion}>
			{#each CONDICIONES_IVA as opcion (opcion)}
				<option value={opcion}>{ETIQUETA_CONDICION_IVA[opcion]}</option>
			{/each}
		</select>
	</FormFieldWrapper>
	<div class="grid gap-4 sm:grid-cols-2">
		<FormFieldWrapper
			label="Plazo de pago (días)"
			id="fiscal-plazo"
			ayuda="Calcula el vencimiento de las facturas nuevas y de las pendientes sin uno propio"
		>
			<input
				id="fiscal-plazo"
				class="input"
				inputmode="numeric"
				pattern="[0-9]*"
				maxlength="3"
				placeholder="30"
				bind:value={plazo}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper
			label="Categoría habitual"
			id="fiscal-categoria"
			ayuda="Se aplica también a lo ya cargado como «Otros»"
		>
			<select id="fiscal-categoria" class="select" bind:value={categoria}>
				<option value="">Sin definir</option>
				{#each CATEGORIAS_COMPRA as opcion (opcion)}
					<option value={opcion}>{ETIQUETA_CATEGORIA[opcion]}</option>
				{/each}
			</select>
		</FormFieldWrapper>
	</div>
	<FormFieldWrapper label="Régimen de Ganancias" id="fiscal-regimen">
		<select id="fiscal-regimen" class="select" bind:value={regimenCodigo}>
			<option value="">Sin retención</option>
			{#each regimenes.filter((r) => r.activo) as opcion (opcion.id)}
				<option value={opcion.codigo}>{opcion.codigo} · {opcion.descripcion}</option>
			{/each}
		</select>
	</FormFieldWrapper>
	<label class="label gap-2 text-sm whitespace-normal">
		<input type="checkbox" class="checkbox checkbox-sm" bind:checked={excluido} />
		Presentó certificado de exclusión de Ganancias (no se le retiene)
	</label>
	<div class="grid gap-4 sm:grid-cols-2">
		<FormFieldWrapper label="CBU" id="fiscal-cbu">
			<input id="fiscal-cbu" class="input font-mono" maxlength="30" bind:value={cbu} />
		</FormFieldWrapper>
		<FormFieldWrapper label="Alias" id="fiscal-alias">
			<input id="fiscal-alias" class="input" maxlength="40" bind:value={alias} />
		</FormFieldWrapper>
	</div>
</Modal>
