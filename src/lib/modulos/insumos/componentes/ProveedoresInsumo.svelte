<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { FormFieldWrapper, Modal, SearchSelect, Seccion } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { MONEDAS, NOMBRE_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import { can, tieneImportes } from '#lib/utils/permissions.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal
	} from '#lib/utils/precios.ts';
	import { obtenerProveedores } from '../insumos.remote';
	import { getPresentaciones } from '../presentaciones.remote';
	import {
		getProveedoresInsumo,
		guardarProveedorInsumo,
		quitarProveedorInsumo
	} from '../proveedores.remote';

	type Fila = Awaited<ReturnType<typeof getProveedoresInsumo>>[number];

	let { insumoId, unidad }: { insumoId: number; unidad: string } = $props();

	const filas = $derived(await getProveedoresInsumo(insumoId));
	const todas = $derived(await getPresentaciones());
	const presentaciones = $derived(todas.filter((p) => p.insumo_id === insumoId));
	const puedeEditar = $derived(can(page.data.user, page.data.permisos, 'insumos', 'edit'));
	const veImportes = $derived(tieneImportes(page.data.user, page.data.permisos, 'insumos'));
	const proveedores = $derived(puedeEditar ? await obtenerProveedores() : []);

	let abierto = $state(false);
	let guardando = $state(false);
	let editando = $state<Fila | null>(null);
	let proveedorId = $state('');
	let codigo = $state('');
	let presentacionId = $state('');
	let precio = $state('');
	let precioBase = $state(0);
	let moneda = $state<Moneda>('ARS');
	let preferido = $state(false);

	const presentacionDe = (id: number | null) => presentaciones.find((p) => p.id === id);
	const presentacion = $derived(presentacionDe(Number(presentacionId) || null));
	const elegibles = $derived(
		presentaciones.filter((p) => p.activo || p.id === editando?.presentacion_id)
	);
	const opciones = $derived.by(() => {
		const lista = proveedores.map((p) => ({ value: String(p.id), label: p.nombre }));
		if (editando && !proveedores.some((p) => p.id === editando?.proveedor_id)) {
			lista.unshift({ value: String(editando.proveedor_id), label: editando.nombre });
		}
		return lista;
	});

	const textoPrecio = (valor: number) => (valor ? formatearDosDecimales(valor) : '');

	function detalle(fila: Fila) {
		return [
			fila.codigo_proveedor ? `Cód. ${fila.codigo_proveedor}` : null,
			presentacionDe(fila.presentacion_id)?.nombre,
			fila.ultima_compra ? `Última compra ${formatearFecha(fila.ultima_compra)}` : null
		]
			.filter(Boolean)
			.join(' · ');
	}

	function abrir(fila: Fila | null) {
		editando = fila;
		proveedorId = fila ? String(fila.proveedor_id) : '';
		codigo = fila?.codigo_proveedor ?? '';
		presentacionId = fila?.presentacion_id ? String(fila.presentacion_id) : '';
		precioBase = fila?.ultimo_precio ?? 0;
		precio = textoPrecio(precioBase * (presentacionDe(fila?.presentacion_id ?? null)?.factor ?? 1));
		moneda = fila?.moneda ?? 'ARS';
		preferido = fila?.preferido ?? filas.length === 0;
		abierto = true;
	}

	function cambiarPresentacion(valor: string) {
		presentacionId = valor;
		precio = textoPrecio(precioBase * (presentacion?.factor ?? 1));
	}

	function cambiarPrecio(valor: string) {
		precio = valor;
		precioBase = (parsearNumeroDecimal(valor) ?? 0) / (presentacion?.factor ?? 1);
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando || !proveedorId) return;
		guardando = true;
		try {
			await guardarProveedorInsumo({
				id: editando?.id,
				insumo_id: insumoId,
				proveedor_id: Number(proveedorId),
				codigo_proveedor: codigo,
				presentacion_id: Number(presentacionId) || null,
				ultimo_precio: precioBase || null,
				moneda,
				preferido
			});
			abierto = false;
			await refreshAll();
			toast.success('Proveedor guardado');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar el proveedor'));
		} finally {
			guardando = false;
		}
	}

	function quitar() {
		const fila = editando;
		if (!fila) return;
		abierto = false;
		void confirmarYEjecutar({
			titulo: 'Quitar proveedor',
			accion: 'Quitar',
			mensaje: `¿Quitar a ${fila.nombre} de este insumo? Sus órdenes de compra no cambian.`,
			ejecutar: async () => {
				await quitarProveedorInsumo(fila.id);
				await refreshAll();
			},
			exito: 'Proveedor quitado'
		});
	}
</script>

<Seccion titulo="Proveedores">
	{#snippet acciones()}
		{#if puedeEditar}
			<button class="btn btn-outline btn-sm" onclick={() => abrir(null)}>Agregar</button>
		{/if}
	{/snippet}
	{#if filas.length}
		<ul class="-my-1 divide-y divide-base-300">
			{#each filas as fila (fila.id)}
				{@const suya = presentacionDe(fila.presentacion_id)}
				<li class="py-2 text-sm">
					<div class="flex items-start justify-between gap-3">
						{#if puedeEditar}
							<button class="enlace-fila min-w-0 text-left" onclick={() => abrir(fila)}>
								{fila.nombre}
							</button>
						{:else}
							<span class="min-w-0">{fila.nombre}</span>
						{/if}
						{#if fila.preferido && filas.length > 1}
							<span class="badge shrink-0 badge-ghost badge-sm">Habitual</span>
						{/if}
					</div>
					{#if detalle(fila)}<p class="secundario">{detalle(fila)}</p>{/if}
					{#if fila.ultimo_precio}
						<p class="text-suave tabular-nums">
							{formatearMoneda(fila.ultimo_precio * (suya?.factor ?? 1), fila.moneda)} por {suya?.nombre ??
								unidad}
						</p>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-suave">
			Agregá a quién se lo comprás. Al recibir una orden de compra se actualiza solo.
		</p>
	{/if}
</Seccion>

<Modal
	bind:open={abierto}
	titulo={editando ? 'Editar proveedor' : 'Agregar proveedor'}
	descripcion="Las órdenes de compra a este proveedor proponen estos datos."
	accion={{
		etiqueta: 'Guardar',
		form: 'proveedor-insumo-form',
		pendiente: guardando,
		deshabilitada: !proveedorId
	}}
>
	<form id="proveedor-insumo-form" class="modal-cuerpo" onsubmit={guardar}>
		<SearchSelect
			id="proveedor-insumo"
			label="Proveedor"
			placeholder="Buscar proveedor..."
			options={opciones}
			field={{ value: () => proveedorId, set: (valor) => (proveedorId = valor) }}
			required
		/>
		<div class="grid gap-bloque sm:grid-cols-2">
			<FormFieldWrapper id="proveedor-insumo-codigo" label="Código del proveedor">
				<input
					id="proveedor-insumo-codigo"
					class="input w-full font-mono"
					maxlength="60"
					bind:value={codigo}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="proveedor-insumo-presentacion" label="Cómo lo vende">
				<select
					id="proveedor-insumo-presentacion"
					class="select w-full"
					value={presentacionId}
					onchange={(evento) => cambiarPresentacion(evento.currentTarget.value)}
				>
					<option value="">Por {unidad}</option>
					{#each elegibles as opcion (opcion.id)}
						<option value={String(opcion.id)}>{opcion.nombre}</option>
					{/each}
				</select>
			</FormFieldWrapper>
			{#if veImportes}
				<FormFieldWrapper
					id="proveedor-insumo-precio"
					label="Precio por {presentacion?.nombre ?? unidad}"
				>
					<input
						id="proveedor-insumo-precio"
						class="input w-full"
						inputmode="decimal"
						value={precio}
						oninput={(evento) => cambiarPrecio(evento.currentTarget.value)}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="proveedor-insumo-moneda" label="Moneda">
					<select id="proveedor-insumo-moneda" class="select w-full" bind:value={moneda}>
						{#each MONEDAS as opcion (opcion)}
							<option value={opcion}>{NOMBRE_MONEDA[opcion]}</option>
						{/each}
					</select>
				</FormFieldWrapper>
			{/if}
		</div>
		<div class="flex flex-wrap items-center justify-between gap-grupo">
			{#if editando?.preferido || !filas.length}
				<p class="text-sm text-suave">Es el proveedor habitual.</p>
			{:else}
				<label class="flex items-center gap-grupo text-sm">
					<input type="checkbox" class="checkbox checkbox-sm" bind:checked={preferido} />
					Proveedor habitual
				</label>
			{/if}
			{#if editando}
				<button type="button" class="btn btn-ghost text-error btn-sm" onclick={quitar}>
					Quitar
				</button>
			{/if}
		</div>
	</form>
</Modal>
