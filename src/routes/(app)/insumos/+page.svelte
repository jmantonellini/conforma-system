<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Can,
		ColumnaOrden,
		ExcelMenu,
		FiltroOpciones,
		Highlight,
		Icono,
		Listado,
		TarjetaImagen,
		parametro,
		deRuta
	} from '#lib/ui/index.ts';
	import {
		eliminarInsumo,
		getCategoriasInsumo,
		getInsumos,
		getMarcasYVariantes
	} from '#lib/modulos/insumos/insumos.remote.ts';
	import { getResumenReposicion } from '#lib/modulos/insumos/reposicion.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const veImportes = $derived(tieneImportes(data.user, data.permisos, 'insumos'));
	const busqueda = $derived(parametro('search'));
	const filtros = deRuta('/(app)/insumos', () => data.filtros);
	const listado = $derived(getInsumos(filtros()));
	const resultado = $derived(await listado);
	const categorias = $derived(await getCategoriasInsumo());
	const reposicion = $derived(await getResumenReposicion());
	const { marcas, variantes } = $derived(await getMarcasYVariantes());
	const comoOpciones = (valores: string[]) => valores.map((valor) => ({ valor, etiqueta: valor }));
	const TIPOS = [
		['material', 'Material'],
		['mano_obra', 'Mano de obra'],
		['indirecto', 'Costo indirecto'],
		['herramienta', 'Herramienta']
	] as const;
	const formatearCantidad = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format;
</script>

<Listado
	titulo="Insumos"
	datos={resultado.data}
	total={resultado.total}
	pagina={resultado.currentPage}
	paginas={resultado.totalPages}
	buscar="Código, descripción, marca, variante..."
	vacio="No hay insumos para estos filtros"
>
	{#snippet acciones()}
		{#if reposicion.reglas}
			<a class="btn btn-sm" href={resolve('insumos/reponer')}>
				A reponer
				{#if reposicion.pendientes}
					<span class="badge badge-sm badge-error">{reposicion.pendientes}</span>
				{/if}
			</a>
		{/if}
		<Can modulo="insumos" accion="edit">
			<a class="btn btn-sm" href={resolve('insumos/movimientos')}>Movimientos</a>
		</Can>
		<Can modulo="insumos" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('insumos/crear')}>
				<Icono nombre="mas_simple" /> Nuevo insumo
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Tipo"
			clave="tipo"
			multiple={false}
			opciones={TIPOS.map(([valor, etiqueta]) => ({ valor, etiqueta }))}
		/>
		<FiltroOpciones
			etiqueta="Categoría"
			clave="categoria"
			multiple={false}
			opciones={categorias.map((categoria) => ({
				valor: String(categoria.id),
				etiqueta: categoria.nombre
			}))}
		/>
		{#if marcas.length}
			<FiltroOpciones
				etiqueta="Marca"
				clave="marca"
				multiple={false}
				opciones={comoOpciones(marcas)}
			/>
		{/if}
		{#if variantes.length}
			<FiltroOpciones
				etiqueta="Variante"
				clave="variante"
				multiple={false}
				opciones={comoOpciones(variantes)}
			/>
		{/if}
	{/snippet}
	{#snippet herramientas()}
		<ExcelMenu
			importHref={resolve('insumos/importar')}
			exportHref={resolve('insumos/exportar')}
			canImport={can(data.user, data.permisos, 'insumos', 'create') && veImportes}
			canExport={can(data.user, data.permisos, 'insumos', 'view') && veImportes}
		/>
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="nombre" porDefecto="nombre">Insumo</ColumnaOrden>
		<th>Tipo</th>
		<th>Categoría</th>
		<th>Existencia</th>
		{#if veImportes}
			<ColumnaOrden clave="costo_unitario" porDefecto="nombre" class="text-right">
				Costo
			</ColumnaOrden>
		{/if}
		<th></th>
	{/snippet}
	{#snippet row(insumo: (typeof resultado.data)[number])}
		<td class="max-w-80">
			<div class="flex items-center gap-3">
				{#if insumo.imagen_key}
					<img
						class="size-9 shrink-0 rounded-field border border-base-300 object-cover"
						src={resolve(`insumos/${insumo.id}/imagen`)}
						alt=""
						loading="lazy"
					/>
				{/if}
				<div class="min-w-0">
					<a class="enlace-fila block truncate" href={resolve(`insumos/${insumo.id}`)}>
						<Highlight text={insumo.nombre} query={busqueda} />
					</a>
					<p class="secundario font-mono"><Highlight text={insumo.codigo} query={busqueda} /></p>
				</div>
			</div>
		</td>
		<td>
			<span class="badge badge-ghost badge-sm whitespace-nowrap">
				{typeof insumo.tipo === 'object' ? insumo.tipo?.nombre : insumo.tipo}
			</span>
		</td>
		<td class="text-suave">
			<Highlight text={insumo.categoria?.nombre ?? 'Sin categoría'} query={busqueda} />
		</td>
		<td class="numero text-left">
			{#if insumo.controla_stock}
				<span class={['font-medium', insumo.stock <= 0 && 'text-error']}>
					{formatearCantidad(insumo.stock)}
				</span>
				<span class="secundario">{insumo.unidad}</span>
			{:else}
				<span class="secundario" title="No lleva stock">por {insumo.unidad}</span>
			{/if}
		</td>
		{#if veImportes}
			<td class="numero">{formatearMoneda(insumo.costo_unitario)}</td>
		{/if}
		<td class="w-0">
			<Can modulo="insumos" accion="delete">
				<button
					class="btn btn-square btn-ghost text-tenue btn-sm hover:text-error"
					title="Eliminar"
					onclick={() =>
						confirmarYEjecutar({
							mensaje: `¿Eliminar el insumo ${insumo.nombre}?`,
							ejecutar: () => eliminarInsumo(insumo.id).updates(listado),
							exito: 'Insumo eliminado'
						})}
				>
					<Icono nombre="papelera" />
				</button>
			</Can>
		</td>
	{/snippet}
	{#snippet tarjeta(insumo: (typeof resultado.data)[number])}
		<TarjetaImagen
			href={`/insumos/${insumo.id}`}
			imagen={insumo.imagen_key ? resolve(`insumos/${insumo.id}/imagen`) : null}
			titulo={insumo.nombre}
			subtitulo={insumo.codigo}
		>
			<div class="flex items-baseline justify-between gap-2">
				{#if insumo.controla_stock}
					<span class={['tabular-nums', insumo.stock <= 0 && 'text-error']}>
						{formatearCantidad(insumo.stock)} <span class="secundario">{insumo.unidad}</span>
					</span>
				{:else}
					<span class="secundario">por {insumo.unidad}</span>
				{/if}
				{#if veImportes}
					<span class="font-semibold tabular-nums">{formatearMoneda(insumo.costo_unitario)}</span>
				{/if}
			</div>
		</TarjetaImagen>
	{/snippet}
</Listado>
