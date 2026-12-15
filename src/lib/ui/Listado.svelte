<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import EncabezadoPagina from './EncabezadoPagina.svelte';
	import Icono from './Icono.svelte';
	import PageLayout from './PageLayout.svelte';
	import SelectorVista from './SelectorVista.svelte';
	import Table from './Table.svelte';
	import { filtrar, filtrosActivos, limpiarFiltros, parametro } from './url-filtros';
	import { debounce } from '#lib/utils/debounce.ts';

	let {
		titulo,
		datos,
		total = datos.length,
		pagina = 1,
		paginas = 1,
		buscar = 'Buscar...',
		vacio = 'No hay registros',
		acciones,
		filtros,
		herramientas,
		header,
		row,
		footer,
		resumen,
		tarjeta
	}: {
		titulo: string;
		datos: T[];
		total?: number;
		pagina?: number;
		paginas?: number;
		buscar?: string | false;
		vacio?: string;
		acciones?: Snippet;
		filtros?: Snippet;
		herramientas?: Snippet;
		header: Snippet;
		row: Snippet<[T]>;
		footer?: Snippet;
		resumen?: Snippet;
		tarjeta?: Snippet<[T]>;
	} = $props();

	const enCuadricula = $derived(!!tarjeta && parametro('vista') === 'cuadricula');
	const busquedaUrl = $derived(parametro('search'));
	const hayFiltros = $derived(!!filtros && filtrosActivos().length > 0);
	let texto = $state('');
	let escribiendo = $state(false);

	$effect.pre(() => {
		if (!escribiendo) texto = busquedaUrl;
	});

	const porPagina = $derived(
		pagina < paginas
			? datos.length
			: paginas > 1
				? Math.round((total - datos.length) / (paginas - 1))
				: total
	);
	const desde = $derived(total ? (pagina - 1) * porPagina + 1 : 0);
	const hasta = $derived(Math.min(pagina * porPagina, total));
</script>

<PageLayout>
	<EncabezadoPagina
		{titulo}
		descripcion={`${total} ${total === 1 ? 'registro' : 'registros'}`}
		{acciones}
		fijo
	/>

	<div class="card overflow-hidden">
		{#if buscar !== false || filtros || herramientas || tarjeta}
			<div class="flex items-start gap-grupo border-b border-base-300 p-barra">
				<div class="flex min-w-0 flex-1 flex-wrap items-center gap-grupo">
					{#if buscar !== false}
						<label class="input w-full input-sm sm:w-72">
							<Icono nombre="buscar" class="size-4 opacity-50" />
							<input
								type="search"
								placeholder={buscar}
								bind:value={texto}
								onfocus={() => (escribiendo = true)}
								onblur={() => (escribiendo = false)}
								oninput={() => {
									const valor = texto;
									debounce(() => filtrar({ search: valor }, { reemplazar: true }), 300);
								}}
							/>
						</label>
					{/if}
					{#if filtros}
						<div
							class="flex items-center gap-grupo *:shrink-0 max-sm:w-full max-sm:overflow-x-auto sm:contents"
						>
							{@render filtros()}
							{#if hayFiltros}
								<button
									type="button"
									class="btn shrink-0 btn-ghost font-normal btn-sm"
									onclick={limpiarFiltros}
								>
									Limpiar filtros
								</button>
							{/if}
						</div>
					{/if}
				</div>
				{#if herramientas || tarjeta}
					<div class="flex shrink-0 items-center gap-grupo">
						{@render herramientas?.()}
						{#if tarjeta}
							<SelectorVista
								opciones={[
									{ valor: 'lista', etiqueta: 'Lista', icono: 'lista' },
									{ valor: 'cuadricula', etiqueta: 'Cuadrícula', icono: 'cuadricula' }
								]}
							/>
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		{#if enCuadricula && tarjeta}
			{#if datos.length}
				<ul class="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3 p-3">
					{#each datos as dato, indice (indice)}
						<li class="min-w-0">{@render tarjeta(dato)}</li>
					{/each}
				</ul>
			{:else}
				<div class="flex flex-col items-center gap-2 py-10 text-tenue">
					<Icono nombre="bandeja" class="size-8" />
					{vacio}
				</div>
			{/if}
		{:else}
			<Table data={datos} {header} {row} {footer} emptyMessage={vacio} />
		{/if}

		{#if total > 0}
			<footer
				class="flex flex-wrap items-center justify-between gap-2 border-t border-base-300 px-4 py-2.5 text-sm text-suave"
			>
				<span>Mostrando {desde}–{hasta} de {total}</span>
				{#if resumen}
					<div class="flex flex-wrap items-center gap-x-4 gap-y-1">{@render resumen()}</div>
				{/if}
				{#if paginas > 1}
					<div class="join">
						<button
							class="btn join-item btn-square btn-sm"
							aria-label="Página anterior"
							disabled={pagina <= 1}
							onclick={() => filtrar({ page: pagina - 1 })}
						>
							<Icono nombre="izquierda" />
						</button>
						<span class="btn pointer-events-none join-item font-normal btn-sm">
							{pagina} / {paginas}
						</span>
						<button
							class="btn join-item btn-square btn-sm"
							aria-label="Página siguiente"
							disabled={pagina >= paginas}
							onclick={() => filtrar({ page: pagina + 1 })}
						>
							<Icono nombre="derecha" />
						</button>
					</div>
				{/if}
			</footer>
		{/if}
	</div>
</PageLayout>
