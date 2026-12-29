<script lang="ts">
	import {
		crearProducto,
		getProductos,
		getProductosOpciones,
		getAtributosCategoria
	} from '#lib/modulos/productos/productos.remote.ts';
	import { getInsumosOpciones } from '#lib/modulos/insumos/insumos.remote.ts';
	import {
		Can,
		PageLayout,
		FormSelect,
		FormTexto,
		FormFieldWrapper,
		FormActions,
		SearchSelect,
		Seccion
	} from '#lib/ui/index.ts';
	import { Delete } from '#lib/ui/icons/index.ts';
	import { contienePalabras } from '#lib/utils/busqueda.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { page } from '$app/state';
	import { afterNavigate, goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { formatearMoneda, redondearPrecio } from '#lib/utils/precios.ts';
	import CamposVehiculo from '#lib/modulos/productos/componentes/CamposVehiculo.svelte';
	import MargenPrecio from '#lib/modulos/productos/componentes/MargenPrecio.svelte';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import { esAutoparte, ETIQUETA_TIPO_PIEZA, TIPOS_PIEZA } from '#lib/modulos/productos/tipos.ts';
	import AtributosCampos from '#lib/modulos/productos/componentes/AtributosCampos.svelte';
	import type { ValoresAtributos } from '#lib/modulos/productos/atributos.ts';

	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'productos');
	let categorias: { id: number; nombre: string; slug: string }[] = page.data.categorias;
	let form = crearProducto;
	let planosSeleccionados = $state<File[]>([]);
	let referenciasSeleccionadas = $state<File[]>([]);
	let subiendoAdjuntos = $state(false);
	const todosLosInsumos = $derived(await getInsumosOpciones());
	let filtroInsumos = $state('');
	const insumos = $derived(
		filtroInsumos
			? todosLosInsumos.filter((insumo) =>
					contienePalabras(`${insumo.codigo} ${insumo.nombre}`, filtroInsumos)
				)
			: todosLosInsumos
	);
	let receta = $state([{ insumo_id: '', producto_id: '', cantidad: 1 }]);
	let busquedaProductos = $state('');
	const idsProductosReceta = $derived(
		receta.map((linea) => Number(linea.producto_id)).filter((id) => id > 0)
	);
	const productos = $derived(
		await getProductosOpciones({
			search: busquedaProductos || undefined,
			ids: idsProductosReceta
		})
	);
	let costoReceta = $derived(
		redondearPrecio(
			receta.reduce((total, linea) => {
				const insumo = todosLosInsumos.find((item) => String(item.id) === linea.insumo_id);
				const producto = productos.find((item) => String(item.id) === linea.producto_id);
				return total + (insumo?.costo_unitario ?? producto?.costo_materiales ?? 0) * linea.cantidad;
			}, 0)
		)
	);
	let categoriaSeleccionada = $derived(
		categorias.find(
			(categoria) => String(categoria.id) === crearProducto.fields.categoria_id.value()
		)
	);
	let valoresAtributos = $state<ValoresAtributos>({});
	const definiciones = $derived(
		crearProducto.fields.categoria_id.value()
			? await getAtributosCategoria(Number(crearProducto.fields.categoria_id.value()))
			: []
	);
	let autoparte = $derived(esAutoparte(page.data.user?.modulos, categoriaSeleccionada?.slug));

	function buscarInsumos(search: string) {
		filtroInsumos = search;
	}

	async function buscarProductos(search: string) {
		busquedaProductos = search;
		await getProductosOpciones({ search: search || undefined, ids: idsProductosReceta });
	}

	function agregarInsumo() {
		receta = [...receta, { insumo_id: '', producto_id: '', cantidad: 1 }];
	}

	function quitarInsumo(indice: number) {
		if (receta.length > 1) receta = receta.filter((_, i) => i !== indice);
	}

	function seleccionarPlanos(event: Event) {
		planosSeleccionados = Array.from((event.currentTarget as HTMLInputElement).files ?? []);
	}

	function seleccionarReferencias(event: Event) {
		referenciasSeleccionadas = Array.from((event.currentTarget as HTMLInputElement).files ?? []);
	}

	async function subirArchivosProducto(productoId: number, archivos: File[], esPlano: boolean) {
		if (!archivos.length) return;
		const formData = new FormData();
		formData.set('tipo', 'producto');
		formData.set('entidad_id', String(productoId));
		formData.set('accion', 'create');
		formData.set('categoria', esPlano ? 'plano' : 'general');
		for (const archivo of archivos) formData.append('archivos', archivo);

		const response = await fetch(resolve('adjuntos'), { method: 'POST', body: formData });
		const resultado = (await response.json().catch(() => null)) as {
			error?: string;
			resultados?: { nombre: string; error?: string }[];
		} | null;
		if (!response.ok) throw new Error(resultado?.error || 'No se pudieron subir los archivos');
		const fallidos = (resultado?.resultados ?? []).filter((archivo) => archivo.error);
		if (fallidos.length) {
			throw new Error(fallidos.map((archivo) => `${archivo.nombre}: ${archivo.error}`).join(' · '));
		}
	}

	afterNavigate(({ shallow, type }) => {
		if (shallow && type === 'goto') return;
		form.element?.reset();
	});
</script>

<PageLayout>
	<Can modulo="productos" accion="create">
		<form
			{...form.enhance(async (form) => {
				try {
					if (await form.submit()) {
						const productoId = form.result?.producto?.id;
						toast.success('Producto creado!');
						if (productoId) {
							subiendoAdjuntos = true;
							try {
								await subirArchivosProducto(productoId, planosSeleccionados, true);
								await subirArchivosProducto(productoId, referenciasSeleccionadas, false);
							} catch (error) {
								toast.warning(
									error instanceof Error
										? `El producto se creó, pero algunos archivos no se subieron: ${error.message}`
										: 'El producto se creó, pero algunos archivos no se subieron.'
								);
							} finally {
								subiendoAdjuntos = false;
							}
						}
						await getProductos({}).refresh();
						await refreshAll();
						await goto(resolve('productos'));
					} else {
						toast.error('Error de validación');
					}
				} catch (error) {
					console.log(error);

					toast.error('Error del servidor');
				}
			})}
			class="space-y-3"
		>
			<input {...form.fields.receta.as('hidden', JSON.stringify(receta))} />
			<input {...form.fields.atributos.as('hidden', JSON.stringify(valoresAtributos))} />
			<fieldset class="fieldset seccion">
				<legend class="fieldset-legend">Datos básicos</legend>

				<div class="grid grid-cols-1 gap-4 md:grid-cols-7">
					<FormTexto
						label="Código"
						id="codigo"
						class="input-sm"
						campo={crearProducto.fields.codigo.as('text')}
					/>
					<FormTexto
						contenedor="lg:col-span-2"
						label="Nombre"
						id="nombre"
						class="input-sm"
						campo={crearProducto.fields.nombre.as('text')}
					/>

					<FormSelect
						label="Categoría de producto"
						id="categoria_id"
						campo={crearProducto.fields.categoria_id.as('select')}
						class="select-sm"
						vacia="Seleccionar..."
						lista={categorias}
					/>
					{#if autoparte}
						<FormSelect
							label="Tipo de pieza"
							id="tipo_pieza"
							campo={crearProducto.fields.tipo_pieza.as('select')}
							class="select-sm"
							vacia="Sin definir"
							opciones={TIPOS_PIEZA}
							etiquetas={ETIQUETA_TIPO_PIEZA}
						/>
					{/if}
					{#if veImportes}
						<div class="stat rounded-box border border-base-300 bg-base-100 p-3">
							<div class="stat-title">Costo de receta</div>
							<div class="stat-value text-xl">
								{formatearMoneda(costoReceta)}
							</div>
						</div>
						<MargenPrecio field={crearProducto.fields.margen_porcentaje} costo={costoReceta} />
					{/if}
				</div>
			</fieldset>

			{#if autoparte}
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<fieldset class="fieldset space-y-3 rounded-box border border-base-300 bg-base-200 p-4">
						<legend class="fieldset-legend">Vehículo</legend>
						<CamposVehiculo campos={crearProducto.fields} />
					</fieldset>
				</div>
			{/if}

			{#if definiciones.length}
				<Seccion titulo="Medidas y construcción">
					<AtributosCampos {definiciones} bind:valores={valoresAtributos} />
				</Seccion>
			{/if}

			<Seccion titulo="Notas de fabricación" descripcion="Se imprimen en la orden de fabricación.">
				<textarea
					id="notas_fabricacion"
					class="textarea w-full"
					rows={3}
					{...crearProducto.fields.notas_fabricacion.as('text')}></textarea>
			</Seccion>

			<fieldset class="fieldset seccion">
				<legend class="fieldset-legend">Receta del producto</legend>
				<div class="flex flex-col gap-2">
					{#each receta as linea, indice (indice)}
						<div class="mb-1 grid grid-cols-[minmax(0,1fr)_6rem_5rem_2rem] gap-1 sm:items-center">
							<SearchSelect
								compacto
								label=""
								id={`receta-create-${indice}`}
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
										linea.insumo_id = tipo === 'insumo' ? id : '';
										linea.producto_id = tipo === 'producto' ? id : '';
									}
								}}
								onSearch={async (search) => {
									await Promise.all([buscarInsumos(search), buscarProductos(search)]);
								}}
								options={[
									...insumos.map((insumo) => ({
										value: `insumo:${insumo.id}`,
										label: `${insumo.codigo} - ${insumo.nombre}`
									})),
									...productos
										.filter(
											(producto) =>
												!busquedaProductos ||
												`${producto.codigo} ${producto.nombre}`
													.toLowerCase()
													.includes(busquedaProductos.toLowerCase())
										)
										.map((producto) => ({
											value: `producto:${producto.id}`,
											label: `${producto.codigo} - ${producto.nombre}`
										}))
								]}
								onChange={(value: string) => {
									const [tipo, id] = value.split(':');
									linea.insumo_id = tipo === 'insumo' ? id : '';
									linea.producto_id = tipo === 'producto' ? id : '';
								}}
							/>
							<input
								class="input w-full min-w-0 text-right input-sm"
								type="number"
								min="0"
								step="0.0001"
								bind:value={linea.cantidad}
							/>
							<span class="label truncate whitespace-nowrap">
								{todosLosInsumos.find((insumo) => String(insumo.id) === linea.insumo_id)?.unidad ??
									(linea.producto_id ? 'Producto' : '-')}
							</span>
							<button
								type="button"
								class="btn btn-square btn-ghost text-error btn-sm sm:justify-self-end"
								title="Quitar componente"
								aria-label="Quitar componente"
								onclick={() => quitarInsumo(indice)}
							>
								<Delete />
							</button>
						</div>
					{/each}
					<button type="button" class="btn w-fit btn-outline btn-sm" onclick={agregarInsumo}>
						+ Agregar componente
					</button>
				</div>
			</fieldset>
			<fieldset class="fieldset seccion">
				<legend class="fieldset-legend">Planos, fotos y referencias</legend>
				<div class="grid gap-4 md:grid-cols-2">
					<FormFieldWrapper id="planos_producto" label="Planos de fabricación">
						<input
							type="file"
							multiple
							accept="image/jpeg,image/png,image/webp"
							class="file-input w-full"
							disabled={!!crearProducto.pending || subiendoAdjuntos}
							onchange={seleccionarPlanos}
						/>
						{#if planosSeleccionados.length}
							<p class="mt-1 text-sm text-suave">
								{planosSeleccionados.map((archivo) => archivo.name).join(', ')}
							</p>
						{/if}
					</FormFieldWrapper>
					<FormFieldWrapper id="referencias_producto" label="Fotos y referencias">
						<input
							type="file"
							multiple
							accept="image/jpeg,image/png,image/webp,audio/ogg,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav,video/mp4,application/pdf"
							class="file-input w-full"
							disabled={!!crearProducto.pending || subiendoAdjuntos}
							onchange={seleccionarReferencias}
						/>
						{#if referenciasSeleccionadas.length}
							<p class="mt-1 text-sm text-suave">
								{referenciasSeleccionadas.map((archivo) => archivo.name).join(', ')}
							</p>
						{/if}
					</FormFieldWrapper>
				</div>
			</fieldset>
			<FormActions
				cancelHref={resolve('productos')}
				pending={!!crearProducto.pending || subiendoAdjuntos}
				submitText="Guardar Producto"
			/>
		</form>
	</Can>
</PageLayout>
