<script lang="ts">
	import { page } from '$app/state';
	import { FormSelect, FormTexto } from '#lib/ui/index.ts';
	import {
		getCategoriasComp,
		getModelos,
		type actualizarProducto,
		type crearProducto
	} from '#lib/modulos/productos/productos.remote.ts';
	import { TIPOS_USO_PRODUCTO } from '#lib/modulos/productos/tipos.ts';

	type Clave =
		| 'tipo_vehiculo_id'
		| 'marca_id'
		| 'modelo_id'
		| 'anio_desde'
		| 'anio_hasta'
		| 'tipo_uso_id'
		| 'categoria_competencia_id';

	let {
		campos,
		inicial
	}: {
		campos: typeof crearProducto.fields | ReturnType<typeof actualizarProducto.for>['fields'];
		inicial?: Record<Clave, number | null>;
	} = $props();

	const { marcas, tiposVehiculo } = page.data;
	const tiposUso: { id: number; nombre: string; slug: string }[] = page.data.tiposDeUso;
	const texto = (clave: Clave) => inicial && String(inicial[clave]);
	const actual = (clave: 'tipo_vehiculo_id' | 'marca_id' | 'tipo_uso_id') =>
		campos[clave].value() ?? (inicial?.[clave] ? String(inicial[clave]) : '');

	const tipoVehiculo = $derived(actual('tipo_vehiculo_id'));
	const marca = $derived(actual('marca_id'));
	const tipoUso = $derived(tiposUso.find((tipo) => String(tipo.id) === actual('tipo_uso_id')));
	const modelos = $derived(marca ? await getModelos(Number(marca)) : []);
	const chico = $derived(!inicial);
	const select = $derived(chico ? 'select-sm' : '');
	const anio = $derived({
		class: chico ? 'input-sm' : '',
		min: '1900',
		max: '2100',
		step: '1'
	});
	const grilla = $derived(chico ? 'grid grid-cols-1 gap-4' : 'grid gap-4');
</script>

<div class={[grilla, chico ? 'md:grid-cols-3' : 'sm:grid-cols-3']}>
	<FormSelect
		label="Tipo"
		id="tipo_vehiculo_id"
		campo={campos.tipo_vehiculo_id.as('select', texto('tipo_vehiculo_id'))}
		class={select}
		vacia="Seleccionar..."
		lista={tiposVehiculo}
	/>
	<FormSelect
		label="Marca"
		id="marca_id"
		campo={campos.marca_id.as('select', texto('marca_id'))}
		class={select}
		disabled={!!inicial && !tipoVehiculo}
		vacia="Seleccionar..."
	>
		{#each marcas as m (m.id)}
			<option value={String(m.id)}>
				{#if m.logo_url}<img src={m.logo_url} alt={m.nombre} class="h-5 w-5 object-contain" />
				{/if}
				{m.nombre}
			</option>
		{/each}
	</FormSelect>
	<FormSelect
		label="Modelo"
		id="modelo_id"
		campo={campos.modelo_id.as('select', texto('modelo_id'))}
		class={select}
		disabled={!!inicial && !marca}
		vacia="Seleccionar..."
		lista={modelos}
	/>
</div>

<div class={[grilla, chico ? 'md:grid-cols-2' : 'sm:grid-cols-2']}>
	<FormTexto
		label="Año desde"
		id="anio_desde"
		error={campos.anio_desde.issues()?.[0]?.message}
		campo={campos.anio_desde.as('number', inicial?.anio_desde ?? undefined)}
		placeholder="Ej: 2010"
		{...anio}
	/>
	<FormTexto
		label="Año hasta"
		id="anio_hasta"
		ayuda="Vacío si sigue vigente"
		error={campos.anio_hasta.issues()?.[0]?.message}
		campo={campos.anio_hasta.as('number', inicial?.anio_hasta ?? undefined)}
		placeholder="Ej: 2016"
		{...anio}
	/>
</div>

<div class={[grilla, chico ? 'md:grid-cols-2' : 'sm:grid-cols-2']}>
	<FormSelect
		label="Tipo de uso"
		id="tipo_uso_id"
		campo={campos.tipo_uso_id.as('select', texto('tipo_uso_id'))}
		class={select}
		vacia="Seleccionar..."
		lista={tiposUso}
	/>
	{#if tipoUso?.slug === TIPOS_USO_PRODUCTO.COMPETENCIA}
		<FormSelect
			label="Categoría de competencia"
			id="categoria_competencia_id"
			campo={campos.categoria_competencia_id.as('select', texto('categoria_competencia_id'))}
			class={select}
			vacia="Seleccionar..."
			lista={tipoVehiculo ? await getCategoriasComp(Number(tipoVehiculo)) : []}
		/>
	{/if}
</div>
