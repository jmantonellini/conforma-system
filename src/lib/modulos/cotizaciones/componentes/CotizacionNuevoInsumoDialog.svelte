<script lang="ts">
	import { FormSelect, FormTexto, Modal } from '#lib/ui/index.ts';
	import type { LineaEdicion } from '#lib/modulos/cotizaciones/tipos.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';

	type Opcion = { id: number; nombre: string };
	type Props = {
		open?: boolean;
		contexto?: string;
		tipos: Opcion[];
		categorias: Opcion[];
		unidades: Opcion[];
		onAgregar: (insumo: NonNullable<LineaEdicion['nuevo_insumo']>) => void;
	};
	let {
		open = $bindable(false),
		contexto = 'cotización',
		tipos,
		categorias,
		unidades,
		onAgregar
	}: Props = $props();
	let nuevoInsumo = $state(formularioVacio());
	let costoUnitario = $derived(parsearNumeroDecimal(nuevoInsumo.costo_unitario));
	let valido = $derived(
		!!nuevoInsumo.nombre.trim() &&
			!!tipos.find((tipo) => tipo.id === Number(nuevoInsumo.tipo_id)) &&
			!!unidades.find((unidad) => unidad.id === Number(nuevoInsumo.unidad_id)) &&
			costoUnitario !== null &&
			costoUnitario >= 0
	);

	function formularioVacio() {
		return {
			nombre: '',
			tipo_id: tipos[0]?.id.toString() ?? '',
			categoria_id: '',
			unidad_id: unidades[0]?.id.toString() ?? '',
			costo_unitario: ''
		};
	}

	export function abrir(nombre = '') {
		nuevoInsumo = { ...formularioVacio(), nombre: nombre.trim() };
		open = true;
	}

	function confirmar() {
		if (!valido || costoUnitario === null) return;
		const tipo = tipos.find((opcion) => opcion.id === Number(nuevoInsumo.tipo_id));
		const unidad = unidades.find((opcion) => opcion.id === Number(nuevoInsumo.unidad_id));
		if (!tipo || !unidad) return;

		onAgregar({
			nombre: nuevoInsumo.nombre.trim(),
			tipo_id: tipo.id,
			categoria_id: Number(nuevoInsumo.categoria_id) || undefined,
			unidad_id: unidad.id,
			unidad: unidad.nombre,
			costo_unitario: costoUnitario
		});
		cerrar();
	}

	function cerrar() {
		open = false;
		nuevoInsumo = formularioVacio();
	}
</script>

<Modal
	bind:open
	titulo="Nuevo insumo"
	descripcion="Se incorpora al catálogo al guardar el {contexto}."
	alCerrar={() => (nuevoInsumo = formularioVacio())}
	accion={{ etiqueta: 'Agregar renglón', deshabilitada: !valido, onclick: confirmar }}
>
	<div class="grid gap-4 sm:grid-cols-2">
		<FormTexto
			label="Nombre"
			id="nuevo-insumo-nombre"
			contenedor="sm:col-span-2"
			bind:value={nuevoInsumo.nombre}
			asterisco
		/>
		<FormSelect
			label="Tipo"
			id="nuevo-insumo-tipo"
			bind:value={nuevoInsumo.tipo_id}
			vacia="Seleccionar tipo..."
			lista={tipos}
		/>
		<FormSelect
			label="Categoría (opcional)"
			id="nuevo-insumo-categoria"
			bind:value={nuevoInsumo.categoria_id}
			vacia="Sin categoría"
			lista={categorias}
		/>
		<FormSelect
			label="Unidad"
			id="nuevo-insumo-unidad"
			bind:value={nuevoInsumo.unidad_id}
			vacia="Seleccionar unidad..."
			lista={unidades}
		/>
		<FormTexto
			label="Costo por unidad"
			id="nuevo-insumo-costo"
			type="text"
			inputmode="decimal"
			bind:value={nuevoInsumo.costo_unitario}
		/>
	</div>
</Modal>
