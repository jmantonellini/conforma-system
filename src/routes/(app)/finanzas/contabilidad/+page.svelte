<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Path } from '$app/types';
	import {
		Can,
		EncabezadoPagina,
		FiltroOpciones,
		FiltroPeriodo,
		Icono,
		Modal,
		PageLayout,
		Seccion,
		Table,
		deRuta,
		filtrar,
		lista,
		parametro
	} from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import CuentaContableDialog from '#lib/modulos/finanzas/componentes/CuentaContableDialog.svelte';
	import RenglonesAsiento from '#lib/modulos/finanzas/componentes/RenglonesAsiento.svelte';
	import SelectorCuentaContable from '#lib/modulos/finanzas/componentes/SelectorCuentaContable.svelte';
	import {
		ETIQUETA_LIBRO,
		ETIQUETA_ROL,
		ETIQUETA_TIPO_CONTABLE,
		LIBROS,
		ROLES_CONTABLES,
		type Libro,
		type RolContable
	} from '#lib/modulos/finanzas/contabilidad.ts';
	import {
		asignarCuentaMovimiento,
		crearPlanBasico,
		getDiario,
		getMayor,
		getPlanCuentas,
		getSumasYSaldos,
		guardarCuentaAutomatica
	} from '#lib/modulos/finanzas/contabilidad.remote.ts';
	import { ETIQUETA_CATEGORIA } from '#lib/modulos/finanzas/tipos.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const VISTAS = [
		{ valor: 'diario', etiqueta: 'Libro diario' },
		{ valor: 'mayor', etiqueta: 'Mayor' },
		{ valor: 'sumas', etiqueta: 'Sumas y saldos' },
		{ valor: 'plan', etiqueta: 'Plan de cuentas' },
		{ valor: 'automaticas', etiqueta: 'Cuentas automáticas' }
	] as const;

	const ruta = deRuta('/(app)/finanzas/contabilidad', () => ({
		vista: parametro('vista', 'diario'),
		periodo: parametro('fecha', 'mes'),
		libros: lista('libro').filter((l): l is Libro => (LIBROS as readonly string[]).includes(l)),
		cuenta: Number(parametro('cuenta')) || null,
		pendientes: parametro('estado') === 'incompletos',
		pagina: Number(parametro('page')) || 1
	}));
	const vista = $derived(ruta().vista);
	const periodo = $derived(ruta().periodo);
	const cuentaId = $derived(ruta().cuenta);

	const plan = $derived(await getPlanCuentas());
	const consultaDiario = $derived(
		getDiario({
			periodo,
			libros: ruta().libros,
			pendientes: ruta().pendientes,
			pagina: ruta().pagina
		})
	);
	const diario = $derived(vista === 'diario' && plan.length ? await consultaDiario : null);
	const sumas = $derived(vista === 'sumas' && plan.length ? await getSumasYSaldos(periodo) : null);
	const mayor = $derived(
		vista === 'mayor' && cuentaId ? await getMayor({ periodo, cuenta_id: cuentaId }) : null
	);
	const importados = $derived(diario?.importados ?? sumas?.importados ?? 0);
	const totalSumas = $derived({
		debe: sumas?.filas.reduce((s, f) => s + f.debe, 0) ?? 0,
		haber: sumas?.filas.reduce((s, f) => s + f.haber, 0) ?? 0
	});
	const cuentaDeRol = (rol: RolContable) => plan.find((c) => c.roles.includes(rol))?.id ?? null;

	let dialogo = $state<CuentaContableDialog>();
	let creando = $state(false);
	let asignando = $state<{ id: number; concepto: string } | null>(null);
	let cuentaElegida = $state<number | null>(null);
	let guardando = $state(false);

	const moneda = (valor: number) => (valor ? formatearMoneda(valor, 'ARS') : '');
	const movimientoDe = (asiento: { clave: string; renglones: { falta?: string }[] }) =>
		asiento.clave.startsWith('movimiento-') &&
		asiento.renglones.some((r) => r.falta === 'cuenta del movimiento')
			? Number(asiento.clave.slice('movimiento-'.length))
			: null;

	async function cargarBasico() {
		creando = true;
		try {
			await crearPlanBasico();
			toast.success('Plan de cuentas creado');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo crear el plan'));
		} finally {
			creando = false;
		}
	}

	async function guardarRol(rol: RolContable, cuenta: number | null) {
		try {
			await guardarCuentaAutomatica({ rol, cuenta_id: cuenta });
			toast.success('Cuenta guardada');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar'));
		}
	}

	async function asignar() {
		if (!asignando || guardando) return;
		if (!cuentaElegida) return toast.error('Elegí la cuenta contable');
		guardando = true;
		try {
			await asignarCuentaMovimiento({ id: asignando.id, cuenta_id: cuentaElegida });
			await consultaDiario.refresh();
			toast.success('Cuenta asignada');
			asignando = null;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo asignar la cuenta'));
		} finally {
			guardando = false;
		}
	}
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Contabilidad"
		descripcion="Los asientos se arman solos con las compras, pagos, ventas, cobranzas y movimientos"
	>
		{#snippet acciones()}
			{#if plan.length}
				<a
					class="btn btn-sm"
					href={resolve(`finanzas/contabilidad/exportar${page.url.search}` as Path as '')}
					data-sveltekit-reload
				>
					Excel
				</a>
				{#if vista === 'plan'}
					<Can modulo="finanzas" accion="edit">
						<button class="btn btn-primary btn-sm" onclick={() => dialogo?.abrir()}>
							<Icono nombre="mas_simple" /> Nueva cuenta
						</button>
					</Can>
				{/if}
			{/if}
		{/snippet}
	</EncabezadoPagina>

	{#if !plan.length}
		<Seccion
			titulo="Todavía no hay plan de cuentas"
			descripcion="Podés empezar con uno básico y después agregar o cambiar cuentas."
		>
			<Can modulo="finanzas" accion="edit">
				<button class="btn w-fit btn-primary btn-sm" disabled={creando} onclick={cargarBasico}>
					{#if creando}<span class="loading loading-xs loading-spinner"></span>{/if}
					Crear plan básico
				</button>
			</Can>
		</Seccion>
	{:else}
		<div role="tablist" class="tabs-border tabs tabs-sm">
			{#each VISTAS as opcion (opcion.valor)}
				<button
					role="tab"
					aria-selected={vista === opcion.valor}
					class={['tab', vista === opcion.valor && 'tab-active']}
					onclick={() => filtrar({ vista: opcion.valor === 'diario' ? null : opcion.valor })}
				>
					{opcion.etiqueta}
				</button>
			{/each}
		</div>

		{#if ['diario', 'mayor', 'sumas'].includes(vista)}
			<div class="flex flex-wrap items-end gap-grupo">
				{#if vista === 'mayor'}
					<div class="w-full sm:w-96">
						{#key cuentaId}
							<SelectorCuentaContable
								id="mayor-cuenta"
								label="Cuenta"
								valor={cuentaId}
								alCambiar={(cuenta) => filtrar({ cuenta })}
							/>
						{/key}
					</div>
				{/if}
				<FiltroPeriodo etiqueta={parametro('fecha') ? 'Fecha' : 'Fecha: este mes'} clave="fecha" />
				{#if vista === 'diario'}
					<FiltroOpciones
						etiqueta="Subdiario"
						clave="libro"
						opciones={LIBROS.map((valor) => ({ valor, etiqueta: ETIQUETA_LIBRO[valor] }))}
					/>
					<FiltroOpciones
						etiqueta="Estado"
						clave="estado"
						multiple={false}
						opciones={[{ valor: 'incompletos', etiqueta: 'Incompletos' }]}
					/>
				{/if}
			</div>
		{/if}

		{#if importados}
			<div role="alert" class="alert alert-soft text-sm">
				<Icono nombre="alerta" />
				<span>
					Este período incluye {importados} comprobantes importados del sistema anterior. Sus asientos
					oficiales son los de allá.
				</span>
			</div>
		{/if}

		{#if diario}
			{#if diario.pendientes}
				<div role="alert" class="alert alert-soft text-sm alert-warning">
					<Icono nombre="alerta" />
					<span>
						{diario.pendientes === 1
							? 'Hay 1 asiento incompleto'
							: `Hay ${diario.pendientes} asientos incompletos`} en el período.
					</span>
				</div>
			{/if}
			{#each diario.asientos as asiento (asiento.clave)}
				{@const movimiento = movimientoDe(asiento)}
				<Seccion>
					<header class="flex flex-wrap items-start justify-between gap-grupo text-sm">
						<div>
							<a class="font-medium link-hover" href={resolve(asiento.enlace as Path as '')}>
								{asiento.concepto}
							</a>
							<p class="secundario">
								{formatearFecha(asiento.fecha)} · {ETIQUETA_LIBRO[asiento.libro]}
							</p>
						</div>
						{#if movimiento}
							<Can modulo="finanzas" accion="edit">
								<button
									class="btn btn-sm"
									onclick={() => {
										cuentaElegida = null;
										asignando = { id: movimiento, concepto: asiento.concepto };
									}}
								>
									Elegir cuenta
								</button>
							</Can>
						{/if}
					</header>
					<RenglonesAsiento renglones={asiento.renglones} />
					{#each asiento.problemas as problema (problema)}
						<p class="text-sm text-warning">{problema}</p>
					{/each}
				</Seccion>
			{:else}
				<Seccion>
					<div class="flex flex-col items-center gap-2 py-10 text-tenue">
						<Icono nombre="bandeja" class="size-8" />
						No hay asientos en el período
					</div>
				</Seccion>
			{/each}
			<footer class="flex flex-wrap items-center justify-between gap-grupo text-sm">
				<span class="text-suave">
					{diario.total} asientos por {formatearMoneda(diario.debe, 'ARS')}
				</span>
				{#if diario.paginas > 1}
					<div class="join">
						<button
							class="btn join-item btn-square btn-sm"
							aria-label="Página anterior"
							disabled={diario.pagina <= 1}
							onclick={() => filtrar({ page: diario.pagina - 1 })}
						>
							<Icono nombre="izquierda" />
						</button>
						<span class="btn pointer-events-none join-item font-normal btn-sm">
							{diario.pagina} / {diario.paginas}
						</span>
						<button
							class="btn join-item btn-square btn-sm"
							aria-label="Página siguiente"
							disabled={diario.pagina >= diario.paginas}
							onclick={() => filtrar({ page: diario.pagina + 1 })}
						>
							<Icono nombre="derecha" />
						</button>
					</div>
				{/if}
			</footer>
		{:else if vista === 'mayor'}
			<Seccion>
				<Table
					data={mayor?.movimientos ?? []}
					emptyMessage={cuentaId
						? 'La cuenta no tiene movimientos en el período'
						: 'Elegí una cuenta para ver su mayor'}
				>
					{#snippet header()}
						<th>Fecha</th>
						<th>Concepto</th>
						<th class="text-right">Debe</th>
						<th class="text-right">Haber</th>
						<th class="text-right">Saldo</th>
					{/snippet}
					{#snippet row(m)}
						<td class="whitespace-nowrap">{formatearFecha(m.fecha)}</td>
						<td>
							<a class="link-hover" href={resolve(m.enlace as Path as '')}>{m.concepto}</a>
							<p class="secundario">{ETIQUETA_LIBRO[m.libro]}</p>
						</td>
						<td class="numero">{moneda(m.debe)}</td>
						<td class="numero">{moneda(m.haber)}</td>
						<td class="numero">{formatearMoneda(m.saldo, 'ARS')}</td>
					{/snippet}
					{#snippet footer()}
						{#if mayor?.movimientos.length}
							<th colspan="2">Total del período</th>
							<th class="numero">{formatearMoneda(mayor.debe, 'ARS')}</th>
							<th class="numero">{formatearMoneda(mayor.haber, 'ARS')}</th>
							<th class="numero">{formatearMoneda(mayor.saldo, 'ARS')}</th>
						{/if}
					{/snippet}
				</Table>
			</Seccion>
		{:else if sumas}
			<Seccion>
				<Table data={sumas.filas} emptyMessage="No hay asientos en el período">
					{#snippet header()}
						<th>Cuenta</th>
						<th class="hidden xl:table-cell">Tipo</th>
						<th class="text-right">Debe</th>
						<th class="text-right">Haber</th>
						<th class="text-right">Saldo deudor</th>
						<th class="text-right">Saldo acreedor</th>
					{/snippet}
					{#snippet row(f)}
						<td>
							{#if f.cuenta_id}
								<button
									class="text-left link-hover"
									onclick={() => filtrar({ vista: 'mayor', cuenta: f.cuenta_id })}
								>
									{f.nombre}
								</button>
								<span class="ms-1 font-mono text-xs text-suave">{f.codigo}</span>
							{:else}
								<span class="text-warning">Sin cuenta</span>
							{/if}
						</td>
						<td class="hidden xl:table-cell">{f.tipo ? ETIQUETA_TIPO_CONTABLE[f.tipo] : ''}</td>
						<td class="numero">{moneda(f.debe)}</td>
						<td class="numero">{moneda(f.haber)}</td>
						<td class="numero">{moneda(Math.max(f.saldo, 0))}</td>
						<td class="numero">{moneda(Math.max(-f.saldo, 0))}</td>
					{/snippet}
					{#snippet footer()}
						<th>Total</th>
						<th class="hidden xl:table-cell"></th>
						<th class="numero">{formatearMoneda(totalSumas.debe, 'ARS')}</th>
						<th class="numero">{formatearMoneda(totalSumas.haber, 'ARS')}</th>
						<th></th>
						<th></th>
					{/snippet}
				</Table>
			</Seccion>
		{:else if vista === 'plan'}
			<Seccion>
				<Table data={plan}>
					{#snippet header()}
						<th>Cuenta</th>
						<th>Código</th>
						<th class="hidden md:table-cell">Categoría de gasto</th>
						<th></th>
					{/snippet}
					{#snippet row(c)}
						<td class={[!c.activa && 'text-tenue']}>
							<span
								class={[!c.imputable && 'font-semibold']}
								style:padding-inline-start="{c.nivel * 1.25}rem"
							>
								{c.nombre}
							</span>
							{#if !c.activa}<span class="ms-1 badge badge-ghost badge-sm">Inactiva</span>{/if}
						</td>
						<td class="font-mono">{c.codigo}</td>
						<td class="hidden md:table-cell">
							{c.categoria ? ETIQUETA_CATEGORIA[c.categoria] : ''}
						</td>
						<td class="text-right">
							<Can modulo="finanzas" accion="edit">
								<button class="btn btn-ghost btn-xs" onclick={() => dialogo?.abrir(c)}>
									Editar
								</button>
							</Can>
						</td>
					{/snippet}
				</Table>
			</Seccion>
		{:else if vista === 'automaticas'}
			<Seccion
				titulo="Cuentas que se usan solas"
				descripcion="El sistema las pone en cada asiento. Las cuentas de los bancos y cajas se eligen al editar cada una en Tesorería."
			>
				<Can modulo="finanzas" accion="edit">
					<div class="grid gap-bloque md:grid-cols-2">
						{#each ROLES_CONTABLES as rol (rol)}
							<SelectorCuentaContable
								id={`rol-${rol}`}
								label={ETIQUETA_ROL[rol]}
								valor={cuentaDeRol(rol)}
								alCambiar={(cuenta) => guardarRol(rol, cuenta)}
							/>
						{/each}
					</div>
				</Can>
			</Seccion>
		{/if}
	{/if}
</PageLayout>

<CuentaContableDialog bind:this={dialogo} {plan} />

<Modal
	bind:open={() => !!asignando, (abierto) => !abierto && (asignando = null)}
	titulo="Elegir cuenta contable"
	descripcion={asignando?.concepto}
	accion={{ etiqueta: 'Guardar', onclick: asignar, pendiente: guardando }}
>
	<SelectorCuentaContable id="movimiento-asignar" bind:valor={cuentaElegida} />
</Modal>
