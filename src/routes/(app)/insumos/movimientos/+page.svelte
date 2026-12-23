<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { getInsumos, getMovimientosInsumos } from '#lib/modulos/insumos/insumos.remote.ts';
	import { getOrdenesFabricacion } from '#lib/modulos/fabricacion/fabricacion-consultas.remote.ts';
	import { EncabezadoPagina, PageLayout } from '#lib/ui/index.ts';
	import ConsumoLote from '#lib/modulos/insumos/componentes/ConsumoLote.svelte';
	import InsumosMovimientosTabla from '#lib/modulos/insumos/componentes/InsumosMovimientosTabla.svelte';
	import IngresoLote from '#lib/modulos/insumos/componentes/IngresoLote.svelte';
	import { can } from '#lib/utils/permissions.ts';

	const insumos = $derived(await getInsumos({ limit: 100 }));
	const empleados = $derived(await getEmpleadosOpciones());
	const puedeVincularOrden = can(page.data.user, page.data.permisos, 'fabricacion', 'view');
	const ordenes = $derived(
		puedeVincularOrden ? await getOrdenesFabricacion({ limit: 100 }) : { ordenes: [] }
	);
	const puedeVerMovimientos = can(page.data.user, page.data.permisos, 'insumos', 'view');
	const puedeEditarInsumos = can(page.data.user, page.data.permisos, 'insumos', 'edit');
	const movimientos = $derived(
		puedeVerMovimientos ? await getMovimientosInsumos({ limit: 100 }) : []
	);

	let vista = $state<'consumo' | 'ingreso'>(
		page.url.searchParams.get('vista') === 'ingreso' ? 'ingreso' : 'consumo'
	);
	const usaCompras = can(page.data.user, page.data.permisos, 'compras', 'view');

	async function refrescar() {
		await Promise.all([
			getInsumos({ limit: 100 }).refresh(),
			getMovimientosInsumos({ limit: 100 }).refresh()
		]);
	}
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Ingresos y consumos"
		volver={{ href: '/insumos', etiqueta: 'Insumos' }}
	/>

	<section class="border-b border-base-300 pb-6">
		{#if puedeEditarInsumos}
			<div role="tablist" class="tabs-box mb-4 tabs w-fit">
				<button
					role="tab"
					class={['tab', vista === 'consumo' && 'tab-active']}
					onclick={() => (vista = 'consumo')}
				>
					Consumo
				</button>
				<button
					role="tab"
					class={['tab', vista === 'ingreso' && 'tab-active']}
					onclick={() => (vista = 'ingreso')}
				>
					Ingreso al stock
				</button>
			</div>

			{#if vista === 'consumo'}
				<ConsumoLote
					insumos={insumos.data}
					{empleados}
					ordenes={ordenes.ordenes}
					ordenId={Number(page.url.searchParams.get('orden')) || null}
					onRegistrado={refrescar}
				/>
			{:else}
				{#if usaCompras}
					<p class="mb-4 text-sm text-suave">
						¿Llega de una orden de compra? Registrá la recepción desde la orden, en
						<a class="link link-primary" href={resolve('compras?estado=enviada,parcial')}>
							compras por recibir
						</a>: suma todos los renglones al stock y queda vinculada a la compra.
					</p>
				{/if}
				<IngresoLote insumos={insumos.data} {empleados} onRegistrado={refrescar} />
			{/if}
		{:else}
			<p class="text-sm text-suave">No tenés permiso para registrar movimientos de insumos.</p>
		{/if}
	</section>

	{#if puedeVerMovimientos}
		<section class="pt-6">
			<h2 class="mb-4 font-semibold">Últimos movimientos</h2>
			<InsumosMovimientosTabla {movimientos} emptyMessage="Todavía no hay movimientos." />
		</section>
	{/if}
</PageLayout>
