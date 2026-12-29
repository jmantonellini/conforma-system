<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		Can,
		EncabezadoDetalle,
		FormActions,
		FormErrors,
		FormFieldWrapper,
		PageLayout
	} from '#lib/ui/index.ts';
	import {
		crearInsumo,
		getInsumoById,
		getCategoriasInsumo,
		obtenerProveedores,
		getTiposInsumo,
		getUnidadesInsumo
	} from '#lib/modulos/insumos/insumos.remote.ts';
	import CamposMarcaVariante from '#lib/modulos/insumos/componentes/CamposMarcaVariante.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { page } from '$app/state';
	import { tieneImportes } from '#lib/utils/permissions.ts';

	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'insumos');

	const desde = Number(page.url.searchParams.get('desde')) || 0;
	const origen = desde ? await getInsumoById(desde) : null;
	const fleteOrigen = origen?.flete_porcentaje ?? 0;
	const costoOrigen = origen
		? Number(((origen.costo_unitario ?? 0) / (1 + fleteOrigen / 100)).toFixed(4))
		: undefined;
	const form = crearInsumo.for(`nuevo-${desde}`);
	let imagen = $state<File | null>(null);
	let imagenPreview = $state('');

	function seleccionarImagen(event: Event) {
		if (imagenPreview) URL.revokeObjectURL(imagenPreview);
		imagen = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
		imagenPreview = imagen ? URL.createObjectURL(imagen) : '';
	}

	async function subirImagen(insumoId: number) {
		if (!imagen) return;
		const datos = new FormData();
		datos.set('imagen', imagen);
		const response = await fetch(resolve(`insumos/${insumoId}/imagen`), {
			method: 'POST',
			body: datos
		});
		if (!response.ok) {
			const resultado: { error?: string } = await response.json();
			throw new Error(resultado.error || 'No se pudo guardar la imagen');
		}
	}

	onDestroy(() => {
		if (imagenPreview) URL.revokeObjectURL(imagenPreview);
	});
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={origen ? 'Nueva variante' : 'Nuevo insumo'}
		subtitulo={origen ? `Copia de ${origen.nombre_completo}` : undefined}
		volver={origen
			? { href: `/insumos/${origen.id}`, etiqueta: origen.nombre_completo }
			: { href: '/insumos', etiqueta: 'Insumos' }}
	/>
	<Can modulo="insumos" accion="create">
		<form
			{...form.enhance(async (instance) => {
				await intentar({ error: () => 'No se pudo crear el insumo' }, async () => {
					if (await instance.submit()) {
						const insumoId = form.result?.insumo?.id;
						if (imagen && insumoId) {
							try {
								await subirImagen(insumoId);
								toast.success('Insumo creado');
							} catch (error) {
								toast.warning(
									error instanceof Error
										? `Insumo creado, pero no se pudo guardar la imagen: ${error.message}`
										: 'Insumo creado, pero no se pudo guardar la imagen'
								);
							}
						}
						if (!imagen || !insumoId) toast.success('Insumo creado');
						goto(resolve(origen && insumoId ? `insumos/${insumoId}` : 'insumos'));
					}
				});
			})}
			class="space-y-6"
		>
			{#if origen}
				<div role="alert" class="alert alert-soft alert-info">
					Se copian los datos, el proveedor habitual y las presentaciones. Completá el código, la
					marca y la variante. El stock empieza en cero.
				</div>
				<input {...form.fields.copiar_de.as('hidden', String(origen.id))} />
				<input {...form.fields.observaciones.as('hidden', origen.observaciones ?? '')} />
			{/if}
			<fieldset class="fieldset seccion">
				<legend class="fieldset-legend">Datos del insumo</legend>
				<div class="grid gap-4 md:grid-cols-2">
					<FormFieldWrapper label="Código" id="codigo" required>
						<input class="input" {...form.fields.codigo.as('text')} />
					</FormFieldWrapper>
					<FormFieldWrapper label="Descripción" id="nombre" required>
						<input class="input" {...form.fields.nombre.as('text', origen?.nombre ?? '')} />
					</FormFieldWrapper>
					<CamposMarcaVariante
						campoMarca={form.fields.marca.as('text')}
						campoVariante={form.fields.variante.as('text')}
					/>
					<FormFieldWrapper label="Imagen (opcional)" id="imagen">
						<input
							class="file-input w-full"
							type="file"
							accept="image/jpeg,image/png,image/webp"
							onchange={seleccionarImagen}
						/>
						{#if imagenPreview}
							<img
								class="mt-2 h-24 w-24 rounded border border-base-300 object-cover"
								src={imagenPreview}
								alt="Vista previa del insumo"
							/>
						{/if}
					</FormFieldWrapper>
					<FormFieldWrapper label="Tipo" id="tipo" required>
						<select
							class="select"
							{...form.fields.tipo.as('select', origen?.tipo?.id?.toString() ?? '')}
						>
							{#each await getTiposInsumo() as tipo (tipo.id)}
								<option value={String(tipo.id)}>{tipo.nombre}</option>
							{/each}
						</select>
					</FormFieldWrapper>
					<FormFieldWrapper label="Categoría" id="categoria_id">
						<select
							class="select"
							{...form.fields.categoria_id.as('select', origen?.categoria_id?.toString() ?? '')}
						>
							<option value="">Sin categoría</option>
							{#each await getCategoriasInsumo() as categoria (categoria.id)}
								<option value={String(categoria.id)}>{categoria.nombre}</option>
							{/each}
						</select>
					</FormFieldWrapper>
					<FormFieldWrapper label="Proveedor" id="proveedor_id">
						<select
							class="select"
							{...form.fields.proveedor_id.as('select', origen?.proveedor?.id?.toString() ?? '')}
						>
							<option value="">Sin proveedor</option>
							{#each await obtenerProveedores() as proveedor (proveedor.id)}
								<option value={String(proveedor.id)}>{proveedor.nombre}</option>
							{/each}
						</select>
					</FormFieldWrapper>
					<FormFieldWrapper label="Unidad" id="unidad" required>
						<select
							class="select"
							{...form.fields.unidad.as('select', origen?.unidad_id?.toString() ?? '')}
						>
							{#each await getUnidadesInsumo() as unidad (unidad.id)}
								<option value={String(unidad.id)}>{unidad.nombre}</option>
							{/each}
						</select>
					</FormFieldWrapper>
					{#if veImportes}
						<FormFieldWrapper label="Costo unitario" id="costo_unitario" required>
							<input
								class="input"
								min="0"
								step="any"
								required
								{...form.fields.costo_unitario.as('number', costoOrigen)}
							/>
						</FormFieldWrapper>
						<FormFieldWrapper label="Flete (%)" id="flete_porcentaje">
							<input
								class="input"
								min="0"
								step="any"
								{...form.fields.flete_porcentaje.as('number', origen ? fleteOrigen : undefined)}
							/>
						</FormFieldWrapper>
					{/if}
				</div>
			</fieldset>
			<FormErrors {form} />
			<FormActions
				cancelHref={resolve('insumos')}
				pending={!!form.pending}
				submitText="Crear insumo"
			/>
		</form>
	</Can>
</PageLayout>
