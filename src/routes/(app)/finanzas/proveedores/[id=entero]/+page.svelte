<script lang="ts">
	import TarjetaDato from '#lib/ui/TarjetaDato.svelte';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import EditarContacto from '#lib/modulos/contactos/componentes/EditarContacto.svelte';
	import { resolve } from '$app/paths';
	import {
		Can,
		Icono,
		Modal,
		PageLayout,
		Seccion,
		Table,
		deRuta,
		EncabezadoDetalle,
		FormSelect,
		FormTexto
	} from '#lib/ui/index.ts';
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
		esNotaCredito
	} from '#lib/modulos/finanzas/tipos.ts';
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
	const envio = new Envio();
	const fiscales = () => ({
		condicion_iva: proveedor.condicion_iva,
		regimen_ganancias: proveedor.regimen_ganancias ?? '',
		excluido_ganancias: proveedor.excluido_ganancias,
		cbu: proveedor.cbu ?? '',
		alias: proveedor.alias ?? '',
		plazo: proveedor.plazo_pago_dias === null ? '' : String(proveedor.plazo_pago_dias),
		categoria: proveedor.categoria_gasto ?? ('' as const)
	});
	let datos = $state(fiscales());

	function editar() {
		datos = fiscales();
		editando = true;
	}

	async function guardar() {
		const { plazo, categoria, ...resto } = datos;
		await envio.intentar({ exito: 'Datos actualizados', error: 'No se pudo guardar' }, async () => {
			await guardarDatosFiscales({
				id: proveedor.id,
				...resto,
				plazo_pago_dias: plazo.trim() ? Number(plazo) : null,
				categoria_gasto: categoria || null
			});
			editando = false;
		});
	}
</script>

<PageLayout>
	<EncabezadoDetalle volver={{ href: '/finanzas/proveedores', etiqueta: 'Saldos de proveedores' }}>
		{#snippet titulo()}
			<EditarContacto id={proveedor.contacto_id}>{proveedor.razon_social}</EditarContacto>
		{/snippet}
		{#snippet subtitulo()}
			{#if proveedor.cuit}CUIT <span class="font-mono">{proveedor.cuit}</span> ·{/if}
			{ETIQUETA_CONDICION_IVA[proveedor.condicion_iva]}
			{#if proveedor.telefono}· {proveedor.telefono}{/if}
		{/snippet}
		{#snippet menu()}
			<Can modulo="finanzas" accion="create">
				<li>
					<a href={resolve(`finanzas/compras/nuevo?proveedor=${proveedor.id}`)}>
						Cargar comprobante
					</a>
				</li>
			</Can>
		{/snippet}
		{#snippet acciones()}
			<Can modulo="finanzas" accion="create">
				<a
					class="btn btn-primary btn-sm"
					href={resolve(`finanzas/pagos/nueva?proveedor=${proveedor.id}`)}
				>
					<Icono nombre="mas_simple" /> Orden de pago
				</a>
			</Can>
		{/snippet}
	</EncabezadoDetalle>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		{#each saldos as saldo (saldo.moneda)}
			<TarjetaDato
				etiqueta={`Le debemos en ${saldo.moneda === 'ARS' ? 'pesos' : 'dólares'}`}
				valor={formatearMoneda(saldo.deuda - saldo.anticipo, saldo.moneda)}
			>
				{#if saldo.anticipo}Anticipos sin aplicar {formatearMoneda(
						saldo.anticipo,
						saldo.moneda
					)}{/if}
			</TarjetaDato>
		{:else}
			<TarjetaDato etiqueta="Saldo" valor="Al día" class="col-span-2" />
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

	<Seccion sinRelleno titulo="Comprobantes pendientes">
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
	</Seccion>

	<div class="grid items-start gap-pagina xl:grid-cols-2">
		<Seccion sinRelleno titulo="Últimos comprobantes">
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
		</Seccion>
		<Seccion sinRelleno titulo="Pagos">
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
		</Seccion>
	</div>
</PageLayout>

<Modal
	bind:open={editando}
	titulo="Datos para pagarle"
	accion={{ etiqueta: 'Guardar', onclick: guardar, pendiente: envio.activo }}
>
	<FormSelect
		label="Condición frente al IVA"
		bind:value={datos.condicion_iva}
		opciones={CONDICIONES_IVA}
		etiquetas={ETIQUETA_CONDICION_IVA}
	/>
	<div class="grid gap-4 sm:grid-cols-2">
		<FormTexto
			label="Plazo de pago (días)"
			ayuda="Calcula el vencimiento de las facturas nuevas y de las pendientes sin uno propio"
			inputmode="numeric"
			pattern="[0-9]*"
			maxlength={3}
			placeholder="30"
			bind:value={datos.plazo}
		/>
		<FormSelect
			label="Categoría habitual"
			ayuda="Se aplica también a lo ya cargado como «Otros»"
			bind:value={datos.categoria}
			vacia="Sin definir"
			opciones={CATEGORIAS_COMPRA}
			etiquetas={ETIQUETA_CATEGORIA}
		/>
	</div>
	<FormSelect
		label="Régimen de Ganancias"
		bind:value={datos.regimen_ganancias}
		vacia="Sin retención"
	>
		{#each regimenes.filter((r) => r.activo) as opcion (opcion.id)}
			<option value={opcion.codigo}>{opcion.codigo} · {opcion.descripcion}</option>
		{/each}
	</FormSelect>
	<label class="label gap-2 text-sm whitespace-normal">
		<input type="checkbox" class="checkbox checkbox-sm" bind:checked={datos.excluido_ganancias} />
		Presentó certificado de exclusión de Ganancias (no se le retiene)
	</label>
	<div class="grid gap-4 sm:grid-cols-2">
		<FormTexto label="CBU" class="font-mono" maxlength={30} bind:value={datos.cbu} />
		<FormTexto label="Alias" maxlength={40} bind:value={datos.alias} />
	</div>
</Modal>
