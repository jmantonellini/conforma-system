<script lang="ts">
	import { page } from '$app/state';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import { resolve } from '$app/paths';
	import {
		Can,
		ColumnaOrden,
		FiltroOpciones,
		Highlight,
		Icono,
		Listado,
		TarjetaImagen,
		parametro,
		deRuta
	} from '#lib/ui/index.ts';
	import {
		eliminarProducto,
		getCategorias,
		getProductos
	} from '#lib/modulos/productos/productos.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { formatearAnios } from '#lib/modulos/productos/anios.ts';
	import { ETIQUETA_TIPO_PIEZA, TIPOS_PIEZA, usaAutopartes } from '#lib/modulos/productos/tipos.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const autopartes = usaAutopartes(page.data.user?.modulos);
	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'productos');
	const busqueda = $derived(parametro('search'));
	const filtros = deRuta('/(app)/productos', () => data.filtros);
	const listado = $derived(getProductos(filtros()));
	const resultado = $derived(await listado);
	const listaCategorias = $derived(await getCategorias());
	const categorias = $derived(new Map(listaCategorias.map((c) => [c.id, c.nombre])));
</script>

<Listado
	titulo="Productos"
	datos={resultado.data}
	total={resultado.total}
	pagina={resultado.currentPage}
	paginas={resultado.totalPages}
	buscar={autopartes ? 'Código, nombre, marca, modelo, año...' : 'Código o nombre...'}
	vacio="No hay productos para estos filtros"
>
	{#snippet acciones()}
		<Can modulo="productos" accion="create">
			<a class="btn btn-primary btn-sm" href={resolve('productos/crear')}>
				<Icono nombre="mas_simple" /> Nuevo producto
			</a>
		</Can>
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Categoría"
			clave="categoria"
			multiple={false}
			opciones={listaCategorias.map((categoria) => ({
				valor: String(categoria.id),
				etiqueta: categoria.nombre
			}))}
		/>
		{#if autopartes}
			<FiltroOpciones
				etiqueta="Tipo"
				clave="tipo"
				multiple={false}
				opciones={TIPOS_PIEZA.map((tipo) => ({ valor: tipo, etiqueta: ETIQUETA_TIPO_PIEZA[tipo] }))}
			/>
		{/if}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="nombre" porDefecto="nombre">Producto</ColumnaOrden>
		<th>Categoría</th>
		{#if autopartes}
			<th>Vehículo</th>
		{/if}
		{#if veImportes}
			<th class="text-right">Costo receta</th>
			<th class="text-right">Precio lista</th>
		{/if}
		<th></th>
	{/snippet}
	{#snippet row(producto: (typeof resultado.data)[number])}
		<td>
			<a class="enlace-fila" href={resolve(`productos/${producto.id}`)}>
				<Highlight text={producto.nombre} query={busqueda} />
			</a>
			<p class="secundario font-mono"><Highlight text={producto.codigo} query={busqueda} /></p>
			{#if producto.receta_pendiente}
				<span class="badge badge-soft badge-xs badge-warning">Receta pendiente</span>
			{/if}
		</td>
		<td class="text-suave">
			{categorias.get(producto.categoria_id ?? 0) ?? '-'}
			{#if autopartes && producto.tipo_pieza}
				<p class="secundario">{ETIQUETA_TIPO_PIEZA[producto.tipo_pieza]}</p>
			{/if}
		</td>
		{#if autopartes}
			<td>
				<Highlight
					text={[
						producto.marca?.nombre,
						producto.modelo?.nombre,
						formatearAnios(producto.anio_desde, producto.anio_hasta)
					]
						.filter(Boolean)
						.join(' · ') || '-'}
					query={busqueda}
				/>
			</td>
		{/if}
		{#if veImportes}
			<td class="numero text-suave">{formatearMoneda(producto.costo_materiales)}</td>
			<td class="numero font-medium">{formatearMoneda(producto.precio_venta)}</td>
		{/if}
		<td class="w-0">
			<Can modulo="productos" accion="delete">
				<button
					class="btn btn-square btn-ghost text-tenue btn-sm hover:text-error"
					title="Eliminar"
					onclick={() =>
						confirmarYEjecutar({
							mensaje: `¿Eliminar el producto ${producto.nombre}?`,
							ejecutar: () => eliminarProducto(producto.id).updates(listado),
							exito: 'Producto eliminado'
						})}
				>
					<Icono nombre="papelera" />
				</button>
			</Can>
		</td>
	{/snippet}
	{#snippet tarjeta(producto: (typeof resultado.data)[number])}
		<TarjetaImagen
			href={`/productos/${producto.id}`}
			imagen={producto.portada_id
				? `${resolve(`adjuntos/${producto.portada_id}`)}?miniatura`
				: null}
			titulo={producto.nombre}
			subtitulo={[producto.codigo, categorias.get(producto.categoria_id ?? 0)]
				.filter(Boolean)
				.join(' · ')}
		>
			<div class="flex items-center justify-between gap-2">
				{#if veImportes}
					<span class="font-semibold tabular-nums">{formatearMoneda(producto.precio_venta)}</span>
				{/if}
				{#if producto.receta_pendiente}
					<span class="badge badge-soft badge-xs badge-warning">Receta pendiente</span>
				{/if}
			</div>
		</TarjetaImagen>
	{/snippet}
</Listado>
