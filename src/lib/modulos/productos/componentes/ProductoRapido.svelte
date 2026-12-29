<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FormSelect, FormTexto, FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import {
		crearProductoRapido,
		getAtributosCategoria,
		getCategorias,
		getMarcas,
		getModelos,
		getTiposVehiculo
	} from '#lib/modulos/productos/productos.remote.ts';
	import AtributosCampos from './AtributosCampos.svelte';
	import type { ValoresAtributos } from '../atributos';
	import { usaAutopartes } from '../tipos';

	type Creado = Awaited<ReturnType<typeof crearProductoRapido>>;

	let { onCreado }: { onCreado: (producto: Creado) => void } = $props();

	const autopartes = $derived(usaAutopartes(page.data.user?.modulos));
	let open = $state(false);
	let guardando = $state(false);
	let nombre = $state('');
	let categoriaId = $state('');
	let tipoVehiculoId = $state('');
	let marcaId = $state('');
	let modeloId = $state('');
	let notas = $state('');
	let atributos = $state<ValoresAtributos>({});

	const categorias = $derived(open ? await getCategorias() : []);
	const tiposVehiculo = $derived(open && autopartes ? await getTiposVehiculo() : []);
	const marcas = $derived(open && autopartes ? await getMarcas() : []);
	const modelos = $derived(marcaId ? await getModelos(Number(marcaId)) : []);
	const definiciones = $derived(
		categoriaId ? await getAtributosCategoria(Number(categoriaId)) : []
	);

	export function abrir(texto = '') {
		nombre = texto.trim();
		categoriaId = '';
		tipoVehiculoId = '';
		marcaId = '';
		modeloId = '';
		notas = '';
		atributos = {};
		open = true;
	}

	const id = (valor: string) => Number(valor) || undefined;

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (!nombre.trim() || guardando) return;
		await intentar(
			{
				exito: 'Producto creado. Su receta queda pendiente.',
				error: 'No se pudo crear el producto',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				const producto = await crearProductoRapido({
					nombre: nombre.trim(),
					categoria_id: id(categoriaId),
					tipo_vehiculo_id: id(tipoVehiculoId),
					marca_id: id(marcaId),
					modelo_id: id(modeloId),
					atributos,
					notas_fabricacion: notas.trim() || undefined
				});
				onCreado(producto);
				open = false;
			}
		);
	}
</script>

<Modal
	bind:open
	lateral
	titulo="Nuevo producto"
	descripcion="Con lo básico y las medidas alcanza. La receta se completa después, desde la cotización o la ficha del producto."
	accion={{
		etiqueta: 'Crear y usar',
		form: 'producto-rapido',
		pendiente: guardando,
		deshabilitada: !nombre.trim()
	}}
>
	<form id="producto-rapido" class="flex flex-col gap-1" onsubmit={guardar}>
		<FormFieldWrapper id="rapido-producto-nombre" label="Nombre" required>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				id="rapido-producto-nombre"
				class="input w-full"
				autofocus
				placeholder={autopartes ? 'Ej.: Escape completo Ford Ranger 3.2' : 'Nombre del producto'}
				bind:value={nombre}
			/>
		</FormFieldWrapper>
		<FormSelect
			id="rapido-producto-categoria"
			label="Categoría"
			ayuda="Define qué medidas se piden."
			bind:value={categoriaId}
			onchange={() => (atributos = {})}
			vacia="Sin categoría"
			lista={categorias}
		/>
		{#if autopartes}
			<div class="grid grid-cols-2 gap-3">
				<FormSelect
					id="rapido-producto-marca"
					label="Marca"
					bind:value={marcaId}
					onchange={() => (modeloId = '')}
					vacia="-"
					lista={marcas}
				/>
				<FormSelect
					id="rapido-producto-modelo"
					label="Modelo"
					bind:value={modeloId}
					disabled={!marcaId}
					vacia="-"
					lista={modelos}
				/>
			</div>
			<FormSelect
				id="rapido-producto-vehiculo"
				label="Tipo de vehículo"
				bind:value={tipoVehiculoId}
				vacia="-"
				lista={tiposVehiculo}
			/>
		{/if}
		{#if definiciones.length}
			<div class="mt-2 rounded-box border border-base-300 p-3">
				<p class="mb-2 text-sm font-semibold">Medidas y construcción</p>
				<AtributosCampos {definiciones} bind:valores={atributos} compacto />
			</div>
		{/if}
		<FormTexto
			id="rapido-producto-notas"
			label="Notas de fabricación"
			rows={2}
			maxlength={2000}
			bind:value={notas}
		/>
		<p class="text-sm text-suave">
			Fotos, planos y margen se cargan desde
			<a class="link" href={resolve('productos')} target="_blank">Productos</a>.
		</p>
	</form>
</Modal>
