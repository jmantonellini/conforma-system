<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		Can,
		EncabezadoDetalle,
		FormActions,
		FormErrors,
		FormFieldWrapper,
		PageLayout,
		Seccion
	} from '#lib/ui/index.ts';
	import {
		actualizarInsumo,
		eliminarInsumo,
		getCategoriasInsumo,
		getInsumos,
		getTiposInsumo,
		getUnidadesInsumo
	} from '#lib/modulos/insumos/insumos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import CamposMarcaVariante from '#lib/modulos/insumos/componentes/CamposMarcaVariante.svelte';
	import PresentacionesInsumo from '#lib/modulos/insumos/componentes/PresentacionesInsumo.svelte';
	import ProveedoresInsumo from '#lib/modulos/insumos/componentes/ProveedoresInsumo.svelte';
	import ReposicionInsumo from '#lib/modulos/insumos/componentes/ReposicionInsumo.svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import StockPorDeposito from '#lib/modulos/insumos/componentes/StockPorDeposito.svelte';
	import { ETIQUETAS_MOVIMIENTO_INSUMO } from '#lib/modulos/insumos/tipos.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const veImportes = $derived(tieneImportes(data.user, data.permisos, 'insumos'));
	const insumo = $derived(data.insumo);
	let editando = $state(false);
	let todosLosUsos = $state(false);
	const USOS_VISIBLES = 8;
	const usos = $derived(todosLosUsos ? insumo.usos : insumo.usos.slice(0, USOS_VISIBLES));
	let version = $state(0);
	const form = $derived(actualizarInsumo.for(`${data.insumo.id}-${version}`));
	const puedeEditar = $derived(can(data.user, data.permisos, 'insumos', 'edit'));

	function cancelarEdicion() {
		version++;
		editando = false;
	}

	const variosDepositos = $derived(new Set(data.movimientos.map((m) => m.deposito)).size > 1);

	const urlImagen = $derived(resolve(`insumos/${insumo.id}/imagen`));
	let subiendo = $state(false);
	const cantidad = (valor: number) =>
		new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format(valor);
	const fleteGuardado = $derived(insumo.flete_porcentaje ?? 0);
	const costoBaseGuardado = $derived(
		Number(((insumo.costo_unitario ?? 0) / (1 + fleteGuardado / 100)).toFixed(4))
	);
	const costoBase = $derived(Number(form.fields.costo_unitario.value() ?? costoBaseGuardado) || 0);
	const flete = $derived(Number(form.fields.flete_porcentaje.value() ?? fleteGuardado) || 0);
	const costoFinal = $derived(costoBase * (1 + flete / 100));

	async function imagen(metodo: 'POST' | 'DELETE', archivo?: File) {
		subiendo = true;
		try {
			const cuerpo = new FormData();
			if (archivo) cuerpo.set('imagen', archivo);
			const respuesta = await fetch(urlImagen, {
				method: metodo,
				body: archivo ? cuerpo : undefined
			});
			if (!respuesta.ok) {
				const { error }: { error?: string } = await respuesta.json().catch(() => ({}));
				throw new Error(error);
			}
			await refreshAll();
			toast.success(metodo === 'POST' ? 'Imagen actualizada' : 'Imagen quitada');
		} catch (error) {
			toast.error((error as Error).message || 'No se pudo actualizar la imagen');
		} finally {
			subiendo = false;
		}
	}
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={insumo.nombre_completo}
		subtitulo={[insumo.codigo, insumo.tipo?.nombre].filter(Boolean).join(' · ')}
		volver={{ href: '/insumos', etiqueta: 'Insumos' }}
		{editando}
		eliminar={{
			modulo: 'insumos',
			mensaje: `¿Eliminar el insumo ${insumo.nombre_completo}? Deja de aparecer en el catálogo.`,
			onConfirmar: async () => {
				await eliminarInsumo(insumo.id).updates(getInsumos);
				toast.success('Insumo eliminado');
				goto(resolve('insumos'));
			}
		}}
	>
		{#snippet acciones()}
			{#if editando}
				<FormActions
					formulario="insumo-form"
					pending={!!form.pending}
					submitText="Guardar cambios"
					onCancel={cancelarEdicion}
				/>
			{:else}
				<Can modulo="insumos" accion="create">
					<a class="btn btn-ghost btn-sm" href={resolve(`insumos/crear?desde=${insumo.id}`)}>
						Duplicar como variante
					</a>
				</Can>
			{/if}
			{#if !editando && puedeEditar}
				<button class="btn btn-sm" onclick={() => (editando = true)}>Editar</button>
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	<section class="flex flex-col gap-5 seccion sm:flex-row sm:items-center">
		<div class="group relative size-28 shrink-0 overflow-hidden rounded-box border border-base-300">
			{#if insumo.imagen_key}
				<img
					src={urlImagen}
					alt="Imagen de {insumo.nombre_completo}"
					class="size-full object-cover"
				/>
			{:else}
				<div class="grid size-full place-items-center bg-base-200 text-xs text-tenue">
					Sin imagen
				</div>
			{/if}
			<Can modulo="insumos" accion="edit">
				<div
					class="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-base-content/60 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
				>
					<label class="btn btn-xs">
						{subiendo ? 'Subiendo...' : insumo.imagen_key ? 'Cambiar' : 'Subir'}
						<input
							type="file"
							class="hidden"
							accept="image/jpeg,image/png,image/webp"
							disabled={subiendo}
							onchange={(e) => {
								const archivo = e.currentTarget.files?.[0];
								if (archivo) void imagen('POST', archivo);
							}}
						/>
					</label>
					{#if insumo.imagen_key}
						<button
							type="button"
							class="btn btn-ghost text-base-100 btn-xs"
							onclick={() => imagen('DELETE')}
						>
							Quitar
						</button>
					{/if}
				</div>
			</Can>
		</div>

		<dl class="datos flex-1">
			<div>
				<dt>Stock</dt>
				{#if insumo.controla_stock}
					<dd class={['text-xl font-semibold tabular-nums', insumo.stock <= 0 && 'text-error']}>
						{cantidad(insumo.stock)} <span class="text-sm font-normal">{insumo.unidad}</span>
					</dd>
				{:else}
					<dd class="text-suave">No lleva stock · se registran horas</dd>
				{/if}
			</div>
			{#if veImportes}
				<div>
					<dt>Costo final</dt>
					<dd class="text-xl font-semibold tabular-nums">
						{formatearMoneda(insumo.costo_unitario)}
						<span class="secundario block font-normal">por {insumo.unidad}</span>
					</dd>
				</div>
			{/if}
			<div>
				<dt>Proveedor habitual</dt>
				<dd>{insumo.proveedor?.nombre ?? 'Sin proveedor'}</dd>
			</div>
			<div>
				<dt>Categoría</dt>
				<dd>{insumo.categoria?.nombre ?? 'Sin categoría'}</dd>
			</div>
		</dl>
	</section>

	<div class="grid items-start gap-pagina lg:grid-cols-3">
		<div class="flex min-w-0 flex-col gap-pagina lg:col-span-2">
			<Can modulo="insumos" accion="edit">
				<form
					{...form.enhance(async (instancia) => {
						try {
							if (await instancia.submit()) {
								await refreshAll();
								editando = false;
								toast.success('Insumo actualizado');
							} else toast.error('Revisá los datos del insumo');
						} catch (error) {
							toast.error(mensajeError(error, 'No se pudo actualizar el insumo'));
						}
					})}
					id="insumo-form"
					class="flex min-w-0 flex-col gap-pagina"
				>
					<fieldset disabled={!editando} class="contents">
						<input {...form.fields.id.as('hidden', String(insumo.id))} />
						<Seccion titulo="Datos del insumo">
							<div class="grid gap-4 sm:grid-cols-2">
								<FormFieldWrapper label="Descripción" id="nombre" required class="sm:col-span-2">
									<input
										id="nombre"
										class="input"
										{...form.fields.nombre.as('text', insumo.nombre)}
									/>
								</FormFieldWrapper>
								<CamposMarcaVariante
									campoMarca={form.fields.marca.as('text', insumo.marca ?? '')}
									campoVariante={form.fields.variante.as('text', insumo.variante ?? '')}
								/>
								<FormFieldWrapper label="Código" id="codigo" required>
									<input
										id="codigo"
										class="input font-mono"
										{...form.fields.codigo.as('text', insumo.codigo)}
									/>
								</FormFieldWrapper>
								<FormFieldWrapper label="Unidad" id="unidad" required>
									<select
										id="unidad"
										class="select"
										{...form.fields.unidad.as('select', insumo.unidad_id?.toString() ?? '')}
									>
										{#each await getUnidadesInsumo() as unidad (unidad.id)}
											<option value={String(unidad.id)}>{unidad.nombre}</option>
										{/each}
									</select>
								</FormFieldWrapper>
								<FormFieldWrapper label="Tipo" id="tipo">
									<select
										id="tipo"
										class="select"
										{...form.fields.tipo.as('select', insumo.tipo?.id?.toString() ?? '')}
									>
										{#each await getTiposInsumo() as tipo (tipo.id)}
											<option value={String(tipo.id)}>{tipo.nombre}</option>
										{/each}
									</select>
								</FormFieldWrapper>
								<FormFieldWrapper label="Categoría" id="categoria_id">
									<select
										id="categoria_id"
										class="select"
										{...form.fields.categoria_id.as(
											'select',
											insumo.categoria_id?.toString() ?? ''
										)}
									>
										<option value="">Sin categoría</option>
										{#each await getCategoriasInsumo() as categoria (categoria.id)}
											<option value={String(categoria.id)}>{categoria.nombre}</option>
										{/each}
									</select>
								</FormFieldWrapper>
							</div>
						</Seccion>

						{#if veImportes}
							<Seccion
								titulo="Costo"
								descripcion="El costo final (con flete) es el que usan las recetas."
							>
								<div class="grid gap-4 sm:grid-cols-3">
									<FormFieldWrapper label="Costo base" id="costo_unitario" required>
										<input
											id="costo_unitario"
											class="input"
											min="0"
											step="any"
											{...form.fields.costo_unitario.as('number', costoBaseGuardado)}
										/>
									</FormFieldWrapper>
									<FormFieldWrapper label="Flete (%)" id="flete_porcentaje">
										<input
											id="flete_porcentaje"
											class="input"
											min="0"
											step="any"
											{...form.fields.flete_porcentaje.as('number', fleteGuardado)}
										/>
									</FormFieldWrapper>
									<div class="campo">
										<span class="text-sm font-medium text-fuerte">Costo final</span>
										<p class="flex h-10 items-center text-lg font-semibold tabular-nums">
											{formatearMoneda(costoFinal)}
										</p>
									</div>
								</div>
							</Seccion>
						{/if}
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

			<Seccion
				titulo="Usado en"
				descripcion={insumo.usos.length
					? `${insumo.usos.length} producto(s) llevan este insumo en su receta.`
					: 'Productos cuya receta lleva este insumo.'}
			>
				{#if insumo.usos.length}
					<div class="-mx-4 overflow-x-auto sm:mx-0">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>Producto</th>
									<th class="hidden sm:table-cell">Código</th>
									<th class="text-right">Cantidad</th>
								</tr>
							</thead>
							<tbody>
								{#each usos as uso (uso.id)}
									<tr class="hover:bg-base-200">
										<td>
											<a
												class="font-medium hover:text-primary"
												href={resolve(`productos/${uso.id}`)}
											>
												{uso.nombre}
											</a>
											<p class="secundario font-mono sm:hidden">{uso.codigo}</p>
										</td>
										<td class="hidden font-mono text-suave sm:table-cell">{uso.codigo}</td>
										<td class="text-right whitespace-nowrap text-suave tabular-nums">
											{cantidad(uso.cantidad)}
											{insumo.unidad}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					{#if insumo.usos.length > USOS_VISIBLES}
						<button
							type="button"
							class="btn self-start btn-ghost btn-sm"
							onclick={() => (todosLosUsos = !todosLosUsos)}
						>
							{todosLosUsos ? 'Mostrar menos' : `Ver los ${insumo.usos.length}`}
						</button>
					{/if}
				{:else}
					<p class="text-sm text-suave">No se usa en ninguna receta.</p>
				{/if}
			</Seccion>
		</div>

		<aside class="flex min-w-0 flex-col gap-pagina">
			{#if insumo.controla_stock}
				<StockPorDeposito insumoId={insumo.id} unidad={insumo.unidad} />
				<ReposicionInsumo insumoId={insumo.id} unidad={insumo.unidad} />
				<PresentacionesInsumo insumoId={insumo.id} unidad={insumo.unidad} />
			{/if}
			<ProveedoresInsumo insumoId={insumo.id} unidad={insumo.unidad} />
			<Seccion titulo="Últimos movimientos">
				{#snippet acciones()}
					<a class="link text-sm link-primary" href={resolve('insumos/movimientos')}>Ver todos</a>
				{/snippet}
				{#if data.movimientos.length}
					<ul class="-my-1 divide-y divide-base-300">
						{#each data.movimientos as movimiento (movimiento.id)}
							{@const entra = ['ingreso', 'ajuste_entrada', 'transferencia_entrada'].includes(
								movimiento.tipo
							)}
							<li class="flex items-start justify-between gap-3 py-2 text-sm">
								<div class="min-w-0">
									<p class="font-medium">
										{ETIQUETAS_MOVIMIENTO_INSUMO[movimiento.tipo] ?? movimiento.tipo}
										{#if movimiento.orden_fabricacion_id}
											<span class="secundario">· OF-{movimiento.orden_fabricacion_id}</span>
										{/if}
									</p>
									<p class="secundario truncate">
										{formatearFecha(movimiento.created_at)} · {movimiento.empleado
											.nombre}{variosDepositos ? ` · ${movimiento.deposito}` : ''} · {movimiento.motivo}
									</p>
								</div>
								<span
									class={[
										'shrink-0 font-medium tabular-nums',
										entra ? 'text-success' : 'text-suave'
									]}
								>
									{entra ? '+' : '−'}{cantidad(movimiento.cantidad)}
								</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-suave">Sin movimientos registrados.</p>
				{/if}
			</Seccion>
		</aside>
	</div>
</PageLayout>
