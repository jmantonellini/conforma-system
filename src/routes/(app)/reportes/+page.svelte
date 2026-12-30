<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		CampoFecha,
		FiltroOpciones,
		GraficoColumnas,
		Icono,
		PageLayout,
		Seccion,
		Table,
		filtrar,
		deRuta
	} from '#lib/ui/index.ts';
	import { can } from '#lib/utils/permissions.ts';
	import Indicador from '#lib/modulos/reportes/componentes/Indicador.svelte';
	import { consultaDesdeUrl } from '#lib/modulos/reportes/consulta.ts';
	import { formatear, formatearEje } from '#lib/modulos/reportes/formato.ts';
	import { PERIODOS, describirRango } from '#lib/modulos/reportes/periodos.ts';
	import { getOpcionesConsumo, getReporte } from '#lib/modulos/reportes/reportes.remote.ts';
	import { seccionesHabilitadas, type Tabla } from '#lib/modulos/reportes/tipos.ts';

	const secciones = $derived(
		seccionesHabilitadas(page.data.user?.modulos, {
			importes: can(page.data.user, page.data.permisos, 'reportes', 'importes'),
			personal: can(page.data.user, page.data.permisos, 'personal')
		})
	);
	const consultaRuta = deRuta('/(app)/reportes', () => consultaDesdeUrl(page.url.searchParams));
	const consulta = $derived.by(() => {
		const pedida = consultaRuta();
		const habilitada = secciones.some((seccion) => seccion.valor === pedida.seccion);
		return habilitada ? pedida : { ...pedida, seccion: secciones[0]?.valor ?? pedida.seccion };
	});
	const opciones = $derived(consulta.seccion === 'entregas' ? await getOpcionesConsumo() : null);
	const FILAS_VISIBLES = 50;
	const FILTROS_CONSUMO = [
		{ clave: 'cliente', etiqueta: 'Cliente', lista: 'clientes' },
		{ clave: 'lugar', etiqueta: 'Lugar', lista: 'lugares' },
		{ clave: 'insumo', etiqueta: 'Insumo', lista: 'insumos' }
	] as const;
	const reporte = $derived(await getReporte(consulta));
	const AGRUPACION = { day: 'por día', week: 'por semana', month: 'por mes' } as const;
	let verTabla = $state(false);
	let elegida = $state<string | null>(null);
	const delPeriodo = $derived(reporte.indicadores.filter((i) => i.grupo !== 'hoy'));
	const deHoy = $derived(reporte.indicadores.filter((i) => i.grupo === 'hoy'));
	const serie = $derived(reporte.series.find((s) => s.titulo === elegida) ?? reporte.series[0]);
</script>

{#snippet tabla(datos: Tabla)}
	{#snippet encabezado()}
		{#each datos.columnas as columna (columna.clave)}
			<th class={[columna.formato !== 'texto' && 'text-right']}>{columna.etiqueta}</th>
		{/each}
	{/snippet}
	{#snippet fila(registro: Tabla['filas'][number])}
		{#each datos.columnas as columna (columna.clave)}
			<td
				class={columna.formato === 'texto'
					? 'max-w-64 truncate'
					: 'text-right whitespace-nowrap tabular-nums'}
			>
				{formatear(registro[columna.clave], columna.formato)}
			</td>
		{/each}
	{/snippet}
	<Seccion sinRelleno titulo={datos.titulo}>
		<Table
			data={datos.filas.slice(0, FILAS_VISIBLES)}
			header={encabezado}
			row={fila}
			emptyMessage={datos.vacio ?? 'Sin datos en este período'}
		/>
		{#if datos.filas.length > FILAS_VISIBLES}
			<p class="border-t border-base-300 px-seccion py-celda text-sm text-suave">
				Se muestran {FILAS_VISIBLES} de {datos.filas.length}. El Excel las trae todas.
			</p>
		{/if}
	</Seccion>
{/snippet}

<PageLayout>
	<header class="encabezado-fijo flex flex-col gap-3">
		<div class="flex flex-wrap items-end justify-between gap-3">
			<div>
				<h1 class="titulo-pagina">Reportes</h1>
				<p class="text-sm text-suave">
					{describirRango(reporte.rango)} · comparado con {describirRango(reporte.previo)}
				</p>
			</div>
			<form method="GET" action={resolve('reportes/exportar')} data-sveltekit-reload>
				<input type="hidden" name="seccion" value={consulta.seccion} />
				<input type="hidden" name="periodo" value={consulta.periodo} />
				<input type="hidden" name="desde" value={reporte.rango.desde} />
				<input type="hidden" name="hasta" value={reporte.rango.hasta} />
				{#each FILTROS_CONSUMO as { clave, lista } (clave)}
					{#if consulta[lista]?.length}
						<input type="hidden" name={clave} value={consulta[lista].join(',')} />
					{/if}
				{/each}
				<button class="btn btn-sm"><Icono nombre="flecha" /> Exportar a Excel</button>
			</form>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<div role="tablist" class="tabs-box tabs tabs-sm">
				{#each secciones as seccion (seccion.valor)}
					<button
						role="tab"
						class={['tab', consulta.seccion === seccion.valor && 'tab-active']}
						aria-selected={consulta.seccion === seccion.valor}
						onclick={() =>
							filtrar({ seccion: seccion.valor, cliente: null, lugar: null, insumo: null })}
					>
						{seccion.etiqueta}
					</button>
				{/each}
			</div>
			<div class="ml-auto flex flex-wrap items-center gap-2">
				<select
					class="select w-44 select-sm"
					aria-label="Período"
					value={consulta.periodo}
					onchange={(e) => filtrar({ periodo: e.currentTarget.value })}
				>
					{#each PERIODOS as periodo (periodo.valor)}
						<option value={periodo.valor}>{periodo.etiqueta}</option>
					{/each}
				</select>
				{#if consulta.periodo === 'personalizado'}
					<CampoFecha
						chico
						class="w-44"
						aria-label="Desde"
						value={reporte.rango.desde}
						onchange={(valor) => valor && filtrar({ desde: valor })}
					/>
					<CampoFecha
						chico
						class="w-44"
						aria-label="Hasta"
						value={reporte.rango.hasta}
						onchange={(valor) => valor && filtrar({ hasta: valor })}
					/>
				{/if}
			</div>
		</div>
		{#if opciones}
			<div class="flex flex-wrap items-center gap-2">
				{#each FILTROS_CONSUMO as { clave, etiqueta, lista } (clave)}
					<FiltroOpciones
						{etiqueta}
						{clave}
						opciones={opciones[lista].map(({ id, nombre }) => ({
							valor: String(id),
							etiqueta: nombre
						}))}
					/>
				{/each}
			</div>
		{/if}
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		{#each delPeriodo as indicador (indicador.etiqueta)}
			<Indicador {indicador} />
		{/each}
	</section>

	{#if deHoy.length}
		<section class="flex flex-col gap-2">
			<h2 class="text-sm font-medium text-suave">Situación hoy</h2>
			<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
				{#each deHoy as indicador (indicador.etiqueta)}
					<Indicador {indicador} />
				{/each}
			</div>
		</section>
	{/if}

	<Seccion titulo={serie.titulo} descripcion="Evolución {AGRUPACION[reporte.agrupacion]}">
		{#snippet acciones()}
			{#if reporte.series.length > 1}
				<div role="tablist" class="tabs-box tabs tabs-xs">
					{#each reporte.series as opcion (opcion.titulo)}
						<button
							role="tab"
							class={['tab', serie.titulo === opcion.titulo && 'tab-active']}
							aria-selected={serie.titulo === opcion.titulo}
							onclick={() => (elegida = opcion.titulo)}
						>
							{opcion.titulo}
						</button>
					{/each}
				</div>
			{/if}
			<button class="btn btn-ghost btn-xs" onclick={() => (verTabla = !verTabla)}>
				<Icono nombre={verTabla ? 'tablero' : 'lista'} />
				{verTabla ? 'Ver gráfico' : 'Ver tabla'}
			</button>
		{/snippet}
		{#if verTabla}
			{@render tabla({
				titulo: serie.titulo,
				columnas: [
					{ clave: 'etiqueta', etiqueta: 'Período', formato: 'texto' },
					...reporte.series.map((s) => ({
						clave: s.titulo,
						etiqueta: s.titulo,
						formato: s.formato
					}))
				],
				filas: serie.puntos.map((punto, indice) => ({
					etiqueta: punto.etiqueta,
					...Object.fromEntries(reporte.series.map((s) => [s.titulo, s.puntos[indice]?.valor ?? 0]))
				}))
			})}
		{:else}
			<GraficoColumnas
				titulo="{serie.titulo} {AGRUPACION[reporte.agrupacion]}"
				puntos={serie.puntos}
				formatear={(valor) => formatear(valor, serie.formato)}
				formatearEje={(valor) => formatearEje(valor, serie.formato)}
			/>
		{/if}
	</Seccion>

	<div class="grid items-start gap-pagina xl:grid-cols-2">
		{#each reporte.tablas as datos (datos.titulo)}
			{@render tabla(datos)}
		{/each}
	</div>
</PageLayout>
