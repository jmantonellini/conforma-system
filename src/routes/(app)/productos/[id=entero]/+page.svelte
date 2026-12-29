<script lang="ts">
	import { intentar, alEnviar } from '#lib/ui/acciones.ts';
	import {
		getModelos,
		getCategoriasComp,
		actualizarProducto,
		eliminarProducto,
		getAtributosCategoria,
		getProductos,
		getProductosOpciones
	} from '#lib/modulos/productos/productos.remote.ts';
	import AtributosCampos from '#lib/modulos/productos/componentes/AtributosCampos.svelte';
	import {
		Can,
		EncabezadoDetalle,
		FormErrors,
		Icono,
		PageLayout,
		FormFieldWrapper,
		FormActions,
		SearchSelect,
		Seccion
	} from '#lib/ui/index.ts';
	import ArchivosAdjuntos from '#lib/modulos/adjuntos/componentes/ArchivosAdjuntos.svelte';
	import FabricadosProducto from '#lib/modulos/fabricacion/componentes/FabricadosProducto.svelte';
	import { contienePalabras } from '#lib/utils/busqueda.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import {
		MARGEN_MAX_PORCENTAJE,
		calcularPrecioVenta,
		formatearDosDecimales,
		formatearMoneda,
		redondearPrecio
	} from '#lib/utils/precios.ts';
	import MargenPrecio from '#lib/modulos/productos/componentes/MargenPrecio.svelte';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import type { PageProps } from './$types';
	import {
		esAutoparte,
		ETIQUETA_TIPO_PIEZA,
		TIPOS_PIEZA,
		TIPOS_USO_PRODUCTO,
		usaAutopartes
	} from '#lib/modulos/productos/tipos.ts';
	import { formatearAnios } from '#lib/modulos/productos/anios.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';

	let { data }: PageProps = $props();

	const adjuntos = $derived(data.producto.adjuntos);
	const portada = $derived(adjuntos.find((a) => a.categoria === 'portada'));
	const planos = $derived(adjuntos.filter((a) => a.categoria === 'plano'));
	const archivos = $derived(adjuntos.filter((a) => a.categoria === 'general'));
	let subiendoPortada = $state(false);

	async function subirPortada(archivo: File | undefined) {
		if (!archivo) return;
		const cuerpo = new FormData();
		cuerpo.set('tipo', 'producto');
		cuerpo.set('entidad_id', String(data.producto.id));
		cuerpo.set('accion', 'edit');
		cuerpo.set('categoria', 'portada');
		cuerpo.append('archivos', archivo);
		await intentar(
			{
				error: (causa) => (causa as Error).message || 'No se pudo subir la portada',
				pendiente: (activo) => (subiendoPortada = activo)
			},
			async () => {
				const respuesta = await fetch(resolve('adjuntos'), { method: 'POST', body: cuerpo });
				const resultado = await respuesta.json().catch(() => null);
				const fallo = resultado?.error ?? resultado?.resultados?.[0]?.error;
				if (!respuesta.ok || fallo) throw new Error(fallo);
				await refreshAll();
				toast.success('Portada actualizada');
			}
		);
	}

	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'productos');
	let categorias: { id: number; nombre: string; slug: string }[] = page.data.categorias;
	let tiposVehiculo = page.data.tiposVehiculo;
	let marcas = page.data.marcas;

	let tiposUso: { id: number; nombre: string; slug: string }[] = page.data.tiposDeUso;

	let editando = $state(false);
	let version = $state(0);
	let form = $derived(actualizarProducto.for(`${data.producto.id}-${version}`));
	const puedeEditar = can(page.data.user, page.data.permisos, 'productos', 'edit');

	function cancelarEdicion() {
		version++;
		receta = mapearReceta();
		valoresAtributos = { ...data.producto.atributos };
		editando = false;
	}

	let categoriaActual = $derived(
		form.fields.categoria_id.value() ??
			(data.producto.categoria_id == null ? '' : String(data.producto.categoria_id))
	);
	let tipoVehiculoActual = $derived(
		form.fields.tipo_vehiculo_id.value() ??
			(data.producto.tipo_vehiculo_id == null ? '' : String(data.producto.tipo_vehiculo_id))
	);
	let marcaActual = $derived(
		form.fields.marca_id.value() ??
			(data.producto.marca_id == null ? '' : String(data.producto.marca_id))
	);
	let tipoUsoActual = $derived(
		form.fields.tipo_uso_id.value() ?? String(data.producto.tipo_uso_id)
	);
	let categoriaSeleccionada = $derived(
		categorias.find((categoria) => String(categoria.id) === categoriaActual)
	);
	let valoresAtributos = $derived({ ...data.producto.atributos });
	const definiciones = $derived(
		categoriaActual ? await getAtributosCategoria(Number(categoriaActual)) : []
	);
	let tipoUsoSeleccionado = $derived(
		tiposUso.find((tipoUso) => String(tipoUso.id) === tipoUsoActual)
	);

	const mapearReceta = () =>
		(data.receta ?? []).map((linea) => ({
			insumo_id: linea.insumo_id ? String(linea.insumo_id) : '',
			producto_id: linea.producto_id ? String(linea.producto_id) : '',
			cantidad: linea.cantidad
		}));
	let receta = $derived(mapearReceta());
	let busquedaComponente = $state('');
	const idsProductosReceta = $derived(
		receta.map((linea) => Number(linea.producto_id)).filter((id) => id > 0)
	);
	const productosOpciones = $derived(
		await getProductosOpciones({
			search: busquedaComponente || undefined,
			ids: idsProductosReceta
		})
	);
	async function buscarComponente(termino: string) {
		busquedaComponente = termino;
		await getProductosOpciones({ search: termino || undefined, ids: idsProductosReceta });
	}
	const coincide = (codigo: string, nombre: string) =>
		contienePalabras(`${codigo} ${nombre}`, busquedaComponente);
	const etiquetasComponentes = $derived(
		new Map([
			...(data.receta ?? []).map((linea) =>
				linea.insumo_id
					? [`insumo:${linea.insumo_id}`, `${linea.codigo ?? ''} - ${linea.nombre ?? 'Insumo'}`]
					: [
							`producto:${linea.producto_id}`,
							`${linea.codigo ?? ''} - ${linea.nombre ?? 'Producto'}`
						]
			),
			...data.insumos.map((insumo) => [
				`insumo:${insumo.id}`,
				`${insumo.codigo} - ${insumo.nombre}`
			]),
			...productosOpciones.map((producto) => [
				`producto:${producto.id}`,
				`${producto.codigo} - ${producto.nombre}`
			])
		] as [string, string][])
	);
	const opcionesComponentes = $derived([
		...data.insumos
			.filter((insumo) => coincide(insumo.codigo, insumo.nombre))
			.map((insumo) => ({
				value: `insumo:${insumo.id}`,
				label: `${insumo.codigo} - ${insumo.nombre}`
			})),
		...productosOpciones
			.filter(
				(producto) => producto.id !== data.producto.id && coincide(producto.codigo, producto.nombre)
			)
			.map((producto) => ({
				value: `producto:${producto.id}`,
				label: `${producto.codigo} - ${producto.nombre}`
			}))
	]);
	function opcionesPara(valor: string) {
		const etiqueta = etiquetasComponentes.get(valor);
		if (!valor || !etiqueta || opcionesComponentes.some((opcion) => opcion.value === valor)) {
			return opcionesComponentes;
		}
		return [...opcionesComponentes, { value: valor, label: etiqueta }];
	}
	let costoReceta = $derived(
		redondearPrecio(
			receta.reduce((total, linea) => {
				const insumo = data.insumos.find((item) => item.id === Number(linea.insumo_id));
				const producto = productosOpciones.find((item) => item.id === Number(linea.producto_id));
				return (
					total +
					(insumo?.costo_unitario ?? producto?.costo_materiales ?? 0) * Number(linea.cantidad || 0)
				);
			}, 0)
		)
	);
	let margenPorcentajeActual = $derived(
		Number(form.fields.margen_porcentaje.value() ?? data.producto.margen_porcentaje ?? 0)
	);
	let precioListaActual = $derived(
		form.fields.precio_lista.value() ?? data.producto.precio_lista ?? null
	);
	let precioVenta = $derived(
		costoReceta <= 0
			? precioListaActual
			: margenPorcentajeActual >= 0 && margenPorcentajeActual <= MARGEN_MAX_PORCENTAJE
				? calcularPrecioVenta(costoReceta, margenPorcentajeActual)
				: null
	);
	const ultimaVenta = $derived(data.producto.ultima_venta);

	function agregarInsumo() {
		receta = [...receta, { insumo_id: '', producto_id: '', cantidad: 1 }];
	}

	function actualizarLinea(indice: number, cambios: Partial<(typeof receta)[number]>) {
		receta = receta.map((linea, i) => (i === indice ? { ...linea, ...cambios } : linea));
	}

	const autopartes = $derived(usaAutopartes(page.data.user?.modulos));
	const autoparte = $derived(esAutoparte(page.data.user?.modulos, categoriaSeleccionada?.slug));

	const nombreDe = (lista: { id: number; nombre: string }[], id: number | null) =>
		lista.find((item) => item.id === id)?.nombre;
	const vehiculo = $derived(
		[
			nombreDe(tiposVehiculo, data.producto.tipo_vehiculo_id),
			nombreDe(marcas, data.producto.marca_id),
			formatearAnios(data.producto.anio_desde, data.producto.anio_hasta)
		]
			.filter(Boolean)
			.join(' · ')
	);
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={data.producto.nombre}
		subtitulo={[data.producto.codigo, categoriaSeleccionada?.nombre].filter(Boolean).join(' · ')}
		volver={{ href: '/productos', etiqueta: 'Productos' }}
		{editando}
		eliminar={{
			modulo: 'productos',
			mensaje: `¿Eliminar el producto ${data.producto.nombre}?`,
			onConfirmar: async () => {
				await eliminarProducto(data.producto.id).updates(getProductos);
				toast.success('Producto eliminado');
				goto(resolve('productos'));
			}
		}}
	>
		{#snippet acciones()}
			{#if editando}
				<FormActions
					formulario="producto-form"
					pending={!!form.pending}
					submitText="Guardar cambios"
					onCancel={cancelarEdicion}
				/>
			{:else if puedeEditar}
				<button class="btn btn-sm" onclick={() => (editando = true)}>Editar</button>
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	<section class="flex flex-col gap-5 seccion sm:flex-row">
		<div
			class="group relative aspect-square w-full shrink-0 overflow-hidden rounded-box border border-base-300 bg-base-200 sm:w-48"
		>
			{#if portada}
				<img
					src={`${resolve(`adjuntos/${portada.id}`)}?miniatura`}
					alt="Portada de {data.producto.nombre}"
					class="size-full object-cover"
				/>
			{:else}
				<div class="grid size-full place-items-center p-4 text-center text-sm text-tenue">
					Sin imagen de portada
				</div>
			{/if}
			<Can modulo="productos" accion="edit">
				<label
					class="btn absolute inset-x-2 bottom-2 opacity-0 transition-opacity btn-sm group-focus-within:opacity-100 group-hover:opacity-100"
				>
					{subiendoPortada ? 'Subiendo...' : portada ? 'Cambiar portada' : 'Subir portada'}
					<input
						type="file"
						class="hidden"
						accept="image/jpeg,image/png,image/webp"
						disabled={subiendoPortada}
						onchange={(e) => subirPortada(e.currentTarget.files?.[0])}
					/>
				</label>
			</Can>
		</div>

		<div class="flex min-w-0 flex-1 flex-col justify-between gap-4">
			<dl class="datos">
				<div>
					<dt>Categoría</dt>
					<dd>{categoriaSeleccionada?.nombre ?? 'Sin categoría'}</dd>
				</div>
				{#if autopartes}
					<div>
						<dt>Vehículo</dt>
						<dd>{vehiculo || '-'}</dd>
					</div>
					<div>
						<dt>Uso</dt>
						<dd>{tipoUsoSeleccionado?.nombre ?? '-'}</dd>
					</div>
				{/if}
				<div>
					<dt>Planos</dt>
					<dd>{planos.length || 'Sin planos'}</dd>
				</div>
			</dl>
			{#if veImportes}
				<dl class="grid grid-cols-2 gap-4 border-t border-base-300 pt-4 sm:grid-cols-4">
					<div>
						<dt class="secundario">Costo de receta</dt>
						<dd class="text-lg font-semibold tabular-nums">{formatearMoneda(costoReceta)}</dd>
					</div>
					<div>
						<dt class="secundario">Margen</dt>
						<dd class="text-lg font-semibold tabular-nums">
							{formatearDosDecimales(margenPorcentajeActual)}%
						</dd>
					</div>
					<div>
						<dt class="secundario">Precio de lista</dt>
						<dd class="text-lg font-semibold text-primary tabular-nums">
							{precioVenta ? formatearMoneda(precioVenta) : 'Sin precio'}
						</dd>
						{#if costoReceta <= 0 && precioVenta}
							<dd class="secundario">Precio fijo, sin receta</dd>
						{/if}
					</div>
					<div>
						<dt class="secundario">Última venta</dt>
						{#if ultimaVenta}
							<dd class="text-lg font-semibold tabular-nums">
								{formatearMoneda(ultimaVenta.precio_usd)}
							</dd>
							<dd class="secundario">
								<a class="link" href={resolve(`pedidos/${ultimaVenta.pedido_id}`)}>
									{ultimaVenta.numero_pedido}
								</a>
								· {formatearFecha(ultimaVenta.fecha)}
								{#if ultimaVenta.ventas > 1}· {ultimaVenta.ventas} ventas{/if}
							</dd>
						{:else}
							<dd class="text-lg font-semibold text-tenue">Sin ventas</dd>
						{/if}
					</div>
				</dl>
			{/if}
		</div>
	</section>

	<Can modulo="productos" accion="edit">
		<form
			{...form.enhance(
				alEnviar({
					invalido: 'Revisá los datos del producto',
					error: () => 'No se pudo actualizar el producto. Revisá la receta e intentá de nuevo.',
					despues: async () => {
						await refreshAll();
						editando = false;
						toast.success('Producto actualizado');
					}
				})
			)}
			id="producto-form"
			class="flex flex-col gap-pagina"
		>
			<fieldset disabled={!editando} class="contents">
				<input {...form.fields.id.as('hidden', String(data.producto.id))} />
				<input {...form.fields.receta.as('hidden', JSON.stringify(receta))} />
				<input {...form.fields.atributos.as('hidden', JSON.stringify(valoresAtributos))} />

				<Seccion titulo="Datos generales">
					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<FormFieldWrapper label="Código" id="codigo" required>
							<input
								id="codigo"
								class="input font-mono"
								{...form.fields.codigo.as('text', data.producto.codigo)}
							/>
						</FormFieldWrapper>
						<FormFieldWrapper label="Nombre" id="nombre" required class="lg:col-span-2">
							<input
								id="nombre"
								class="input"
								{...form.fields.nombre.as('text', data.producto.nombre)}
							/>
						</FormFieldWrapper>
						<FormFieldWrapper label="Categoría" id="categoria_id">
							<select
								id="categoria_id"
								class="select"
								{...form.fields.categoria_id.as('select', String(data.producto.categoria_id))}
							>
								<option value="">Seleccionar...</option>
								{#each categorias as cat (cat.id)}
									<option value={String(cat.id)}>{cat.nombre}</option>
								{/each}
							</select>
						</FormFieldWrapper>
						{#if autoparte}
							<FormFieldWrapper label="Tipo de pieza" id="tipo_pieza">
								<select
									id="tipo_pieza"
									class="select"
									{...form.fields.tipo_pieza.as('select', data.producto.tipo_pieza ?? '')}
								>
									<option value="">Sin definir</option>
									{#each TIPOS_PIEZA as tipo (tipo)}
										<option value={tipo}>{ETIQUETA_TIPO_PIEZA[tipo]}</option>
									{/each}
								</select>
							</FormFieldWrapper>
						{/if}
					</div>
				</Seccion>

				{#if autoparte}
					<Seccion titulo="Vehículo">
						<div class="grid gap-4 sm:grid-cols-3">
							<FormFieldWrapper label="Tipo" id="tipo_vehiculo_id">
								<select
									{...form.fields.tipo_vehiculo_id.as(
										'select',
										String(data.producto.tipo_vehiculo_id)
									)}
									class="select w-full"
								>
									<option value="">Seleccionar...</option>
									{#each tiposVehiculo as tv (tv.id)}
										<option value={String(tv.id)}>{tv.nombre}</option>
									{/each}
								</select>
							</FormFieldWrapper>

							<FormFieldWrapper label="Marca" id="marca_id">
								<select
									{...form.fields.marca_id.as('select', String(data.producto.marca_id))}
									class="select w-full"
									disabled={!tipoVehiculoActual}
								>
									<option value="">Seleccionar...</option>
									{#each marcas as m (m.id)}
										<option value={String(m.id)}>
											{#if m.logo_url}<img
													src={m.logo_url}
													alt={m.nombre}
													class="h-5 w-5 object-contain"
												/>
											{/if}
											{m.nombre}
										</option>
									{/each}
								</select>
							</FormFieldWrapper>

							<FormFieldWrapper label="Modelo" id="modelo_id">
								<select
									{...form.fields.modelo_id.as('select', String(data.producto.modelo_id))}
									class="select w-full"
									disabled={!marcaActual}
								>
									<option value="">Seleccionar...</option>
									{#each marcaActual ? await getModelos(Number(marcaActual)) : [] as mod (mod.id)}
										<option value={String(mod.id)}>{mod.nombre}</option>
									{/each}
								</select>
							</FormFieldWrapper>
						</div>

						<div class="grid gap-4 sm:grid-cols-2">
							<FormFieldWrapper
								label="Año desde"
								id="anio_desde"
								error={form.fields.anio_desde.issues()?.[0]?.message}
							>
								<input
									{...form.fields.anio_desde.as('number', data.producto.anio_desde ?? undefined)}
									id="anio_desde"
									class="input w-full"
									min="1900"
									max="2100"
									step="1"
									placeholder="Ej: 2010"
								/>
							</FormFieldWrapper>
							<FormFieldWrapper
								label="Año hasta"
								id="anio_hasta"
								ayuda="Vacío si sigue vigente"
								error={form.fields.anio_hasta.issues()?.[0]?.message}
							>
								<input
									{...form.fields.anio_hasta.as('number', data.producto.anio_hasta ?? undefined)}
									id="anio_hasta"
									class="input w-full"
									min="1900"
									max="2100"
									step="1"
									placeholder="Ej: 2016"
								/>
							</FormFieldWrapper>
						</div>

						<div class="grid gap-4 sm:grid-cols-2">
							<FormFieldWrapper label="Tipo de uso" id="tipo_uso_id">
								<select
									{...form.fields.tipo_uso_id.as('select', String(data.producto.tipo_uso_id))}
									class="select w-full"
								>
									<option value="">Seleccionar...</option>
									{#each tiposUso as tu (tu.id)}
										<option value={String(tu.id)}>{tu.nombre}</option>
									{/each}
								</select>
							</FormFieldWrapper>

							{#if tipoUsoSeleccionado?.slug === TIPOS_USO_PRODUCTO.COMPETENCIA}
								<FormFieldWrapper label="Categoría de competencia" id="categoria_competencia_id">
									<select
										{...form.fields.categoria_competencia_id.as(
											'select',
											String(data.producto.categoria_competencia_id)
										)}
										class="select w-full"
									>
										<option value="">Seleccionar...</option>
										{#each tipoVehiculoActual ? await getCategoriasComp(Number(tipoVehiculoActual)) : [] as cat (cat.id)}
											<option value={String(cat.id)}>{cat.nombre}</option>
										{/each}
									</select>
								</FormFieldWrapper>
							{/if}
						</div>
					</Seccion>
				{/if}

				{#if definiciones.length}
					<Seccion titulo="Medidas y construcción">
						<AtributosCampos {definiciones} bind:valores={valoresAtributos} />
					</Seccion>
				{/if}

				<Seccion titulo="Receta" descripcion="Insumos y subproductos que lleva cada unidad.">
					{#snippet acciones()}
						{#if veImportes}
							<span class="text-sm text-suave">
								Costo: <strong class="tabular-nums">{formatearMoneda(costoReceta)}</strong>
							</span>
						{/if}
					{/snippet}
					<div class="flex flex-col gap-1">
						{#each receta as linea, indice (indice)}
							{@const unidad =
								data.insumos.find((insumo) => String(insumo.id) === linea.insumo_id)?.unidad ??
								(linea.producto_id ? 'Producto' : '-')}
							<div class="mb-1 grid grid-cols-[minmax(0,1fr)_6rem_5rem_2rem] gap-1 sm:items-center">
								<SearchSelect
									compacto
									label=""
									id={`receta-edit-${indice}`}
									placeholder="Buscar componente..."
									field={{
										value: () =>
											linea.insumo_id
												? `insumo:${linea.insumo_id}`
												: linea.producto_id
													? `producto:${linea.producto_id}`
													: '',
										set: (value: string) => {
											const [tipo, id] = value.split(':');
											actualizarLinea(indice, {
												insumo_id: tipo === 'insumo' ? id : '',
												producto_id: tipo === 'producto' ? id : ''
											});
										}
									}}
									options={opcionesPara(
										linea.insumo_id
											? `insumo:${linea.insumo_id}`
											: linea.producto_id
												? `producto:${linea.producto_id}`
												: ''
									)}
									onSearch={buscarComponente}
								/>
								<input
									class="input w-full min-w-0 text-right input-sm"
									type="number"
									min="0"
									step="0.0001"
									value={linea.cantidad}
									oninput={(event) =>
										actualizarLinea(indice, {
											cantidad: Number(event.currentTarget.value) || 0
										})}
								/>
								<span
									class="label w-20 min-w-0 justify-start truncate whitespace-nowrap"
									title={unidad}
								>
									{unidad}
								</span>
								<button
									class="btn btn-square btn-ghost text-error btn-sm"
									title="Quitar componente"
									aria-label="Quitar componente"
									type="button"
									onclick={() => (receta = receta.filter((_, i) => i !== indice))}
								>
									<Icono nombre="papelera" />
								</button>
							</div>
						{/each}
					</div>
					<div class="flex items-center gap-4">
						<button class="btn btn-sm" type="button" onclick={agregarInsumo}>
							<Icono nombre="mas_simple" /> Agregar componente
						</button>
						{#if veImportes}
							<div class="ml-auto grid w-80 grid-cols-2 gap-2">
								<MargenPrecio
									field={form.fields.margen_porcentaje}
									costo={costoReceta}
									inicial={data.producto.margen_porcentaje ?? 0}
									precioLista={form.fields.precio_lista}
									precioListaInicial={data.producto.precio_lista}
									sugerido={ultimaVenta?.precio_usd}
								/>
							</div>
						{/if}
					</div>
				</Seccion>

				<Seccion titulo="Notas de fabricación">
					<textarea
						id="notas_fabricacion"
						class="textarea w-full"
						rows={3}
						{...form.fields.notas_fabricacion.as('text', data.producto.notas_fabricacion ?? '')}
					></textarea>
				</Seccion>
			</fieldset>
			<FormErrors {form} />
			{#if editando}
				<FormActions
					pending={!!form.pending}
					submitText="Guardar cambios"
					onCancel={cancelarEdicion}
				/>
			{/if}
		</form>
	</Can>

	<Can modulo="fabricacion" accion="view">
		<FabricadosProducto productoId={data.producto.id} />
	</Can>

	<div class="grid items-start gap-pagina lg:grid-cols-2">
		<ArchivosAdjuntos
			tipo="producto"
			entidadId={data.producto.id}
			adjuntos={planos}
			categoria="plano"
			titulo="Planos"
			descripcion="Se imprimen en la orden de fabricación."
			vacio="Todavía no hay planos."
		/>
		<ArchivosAdjuntos
			tipo="producto"
			entidadId={data.producto.id}
			adjuntos={archivos}
			titulo="Fotos y archivos"
			descripcion="Proceso de fabricación, producto instalado y otras referencias."
			vacio="Todavía no hay archivos."
		/>
	</div>
</PageLayout>
