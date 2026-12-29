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
		FormSelect,
		FormTexto,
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
					<FormTexto label="Código" id="codigo" campo={form.fields.codigo.as('text')} asterisco />
					<FormTexto
						label="Descripción"
						id="nombre"
						campo={form.fields.nombre.as('text', origen?.nombre ?? '')}
						asterisco
					/>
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
					<FormSelect
						label="Tipo"
						id="tipo"
						campo={form.fields.tipo.as('select', origen?.tipo?.id?.toString() ?? '')}
						asterisco
						lista={await getTiposInsumo()}
					/>
					<FormSelect
						label="Categoría"
						id="categoria_id"
						campo={form.fields.categoria_id.as('select', origen?.categoria_id?.toString() ?? '')}
						vacia="Sin categoría"
						lista={await getCategoriasInsumo()}
					/>
					<FormSelect
						label="Proveedor"
						id="proveedor_id"
						campo={form.fields.proveedor_id.as('select', origen?.proveedor?.id?.toString() ?? '')}
						vacia="Sin proveedor"
						lista={await obtenerProveedores()}
					/>
					<FormSelect
						label="Unidad"
						id="unidad"
						campo={form.fields.unidad.as('select', origen?.unidad_id?.toString() ?? '')}
						asterisco
						lista={await getUnidadesInsumo()}
					/>
					{#if veImportes}
						<FormTexto
							label="Costo unitario"
							id="costo_unitario"
							min="0"
							step="any"
							campo={form.fields.costo_unitario.as('number', costoOrigen)}
							required
						/>
						<FormTexto
							label="Flete (%)"
							id="flete_porcentaje"
							min="0"
							step="any"
							campo={form.fields.flete_porcentaje.as('number', origen ? fleteOrigen : undefined)}
						/>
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
