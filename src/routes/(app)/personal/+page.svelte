<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		BotonExportar,
		ColumnaOrden,
		FiltroOpciones,
		FiltroPeriodo,
		Icono,
		Listado,
		Persona,
		deRuta
	} from '#lib/ui/index.ts';
	import { leerFiltrosEmpleados, valorZona } from '#lib/modulos/personal/filtros.ts';
	import {
		getEmpleadosPersonal,
		getOpcionesPersonal
	} from '#lib/modulos/personal/personal.remote.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';

	const consulta = deRuta('/(app)/personal', () => leerFiltrosEmpleados(page.url.searchParams));
	const empleados = $derived(await getEmpleadosPersonal(consulta()));
	const opciones = $derived(await getOpcionesPersonal());
	type Empleado = (typeof empleados.data)[number];

	const conBajas = $derived(!!consulta().estado);
	const puede = (accion: string) => can(page.data.user, page.data.permisos, 'personal', accion);
	const comoOpciones = (lista: { id: number; nombre: string }[]) =>
		lista.map(({ id, nombre }) => ({ valor: String(id), etiqueta: nombre }));
</script>

<Listado
	titulo="Empleados"
	datos={empleados.data}
	total={empleados.total}
	pagina={empleados.currentPage}
	paginas={empleados.totalPages}
	buscar="Nombre, legajo o DNI..."
	vacio="No hay empleados para estos filtros"
>
	{#snippet acciones()}
		{#if puede('create')}
			<a class="btn btn-primary btn-sm" href={resolve('personal/nuevo')}>
				<Icono nombre="mas_simple" /> Nuevo empleado
			</a>
		{/if}
	{/snippet}
	{#snippet herramientas()}
		<BotonExportar ruta="/personal/exportar" />
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Estado"
			clave="estado"
			multiple={false}
			opciones={[
				{ valor: 'bajas', etiqueta: 'De baja' },
				{ valor: 'todos', etiqueta: 'Activos y de baja' }
			]}
		/>
		<FiltroPeriodo etiqueta="Ingreso" clave="ingreso" />
		{#if opciones.sedes.length}
			<FiltroOpciones etiqueta="Sede" clave="sede" opciones={comoOpciones(opciones.sedes)} />
		{/if}
		{#if opciones.departamentos.length}
			<FiltroOpciones
				etiqueta="Departamento"
				clave="departamento"
				opciones={comoOpciones(opciones.departamentos)}
			/>
		{/if}
		{#if opciones.puestos.length}
			<FiltroOpciones etiqueta="Puesto" clave="puesto" opciones={comoOpciones(opciones.puestos)} />
		{/if}
		{#if opciones.zonas.length}
			<FiltroOpciones
				etiqueta="Zona"
				clave="zona"
				opciones={opciones.zonas.map((zona) => ({ valor: valorZona(zona), etiqueta: zona }))}
			/>
		{/if}
	{/snippet}
	{#snippet header()}
		<ColumnaOrden clave="nombre" porDefecto="nombre">Empleado</ColumnaOrden>
		<ColumnaOrden clave="legajo" porDefecto="nombre" class="hidden sm:table-cell">
			Legajo
		</ColumnaOrden>
		{#if opciones.sedes.length}<th>Sede</th>{/if}
		<ColumnaOrden clave="departamento" porDefecto="nombre">Departamento</ColumnaOrden>
		<ColumnaOrden clave="puesto" porDefecto="nombre">Puesto</ColumnaOrden>
		<th>Zona</th>
		<th class="hidden lg:table-cell">Teléfono</th>
		<ColumnaOrden clave="ingreso" porDefecto="nombre">Ingreso</ColumnaOrden>
		{#if conBajas}<th>Baja</th>{/if}
	{/snippet}
	{#snippet row(empleado: Empleado)}
		<td>
			<a class="enlace-fila" href={resolve(`personal/${empleado.id}`)}>
				<Persona nombre={empleado.nombre} apellido={empleado.apellido} />
			</a>
		</td>
		<td class="hidden font-mono sm:table-cell">{empleado.legajo ?? '-'}</td>
		{#if opciones.sedes.length}<td class="text-suave">{empleado.sede ?? '-'}</td>{/if}
		<td class="text-suave">{empleado.departamento ?? '-'}</td>
		<td class="text-suave">{empleado.puesto ?? '-'}</td>
		<td class="text-suave">{empleado.zona ?? '-'}</td>
		<td class="hidden whitespace-nowrap text-suave lg:table-cell">{empleado.telefono ?? '-'}</td>
		<td class="text-suave">{formatearFecha(empleado.fecha_ingreso)}</td>
		{#if conBajas}
			<td>
				{#if empleado.activo === false}
					<p>{empleado.fecha_baja ? formatearFecha(empleado.fecha_baja) : 'Sin fecha'}</p>
					{#if empleado.motivo_baja}
						<p class="secundario max-w-48 truncate">{empleado.motivo_baja}</p>
					{/if}
				{:else}
					-
				{/if}
			</td>
		{/if}
	{/snippet}
</Listado>
