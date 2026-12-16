<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Can,
		Icono,
		MenuDesplegable,
		PageLayout,
		Table,
		CampoFecha,
		deRuta
	} from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import ChequerasDialog from '#lib/modulos/finanzas/componentes/ChequerasDialog.svelte';
	import CuentaDialog from '#lib/modulos/finanzas/componentes/CuentaDialog.svelte';
	import MovimientoDialog from '#lib/modulos/finanzas/componentes/MovimientoDialog.svelte';
	import {
		conciliarMovimientos,
		eliminarMovimiento,
		getCuentas,
		getMovimientos
	} from '#lib/modulos/finanzas/tesoreria.remote.ts';
	import {
		ETIQUETA_MOVIMIENTO,
		ETIQUETA_TIPO_CUENTA,
		MOVIMIENTOS_MANUALES
	} from '#lib/modulos/finanzas/tipos.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const idRuta = deRuta('/(app)/finanzas/cuentas/[id=entero]', ({ id }) => id);
	const cuentaId = $derived(idRuta());
	const [datos, cuentas] = $derived(
		await Promise.all([getMovimientos({ cuenta_id: cuentaId }), getCuentas()])
	);
	const cuenta = $derived(datos.cuenta);
	const esBanco = $derived(cuenta.tipo !== 'caja');

	let filtro = $state<'todos' | 'pendientes' | 'conciliados'>('todos');
	let busqueda = $state('');
	let seleccion = $state<number[]>([]);
	let fechaConciliacion = $state('');
	let conciliando = $state(false);
	let dialogoCuenta = $state<CuentaDialog>();
	let dialogoMovimiento = $state<MovimientoDialog>();
	let dialogoChequeras = $state<ChequerasDialog>();

	type Movimiento = (typeof datos.movimientos)[number];

	const visibles = $derived(
		datos.movimientos.filter((movimiento) => {
			if (filtro === 'pendientes' && movimiento.conciliado) return false;
			if (filtro === 'conciliados' && !movimiento.conciliado) return false;
			if (!busqueda) return true;
			const texto = `${movimiento.descripcion ?? ''} ${movimiento.recibo ?? ''} ${movimiento.cliente ?? ''}`;
			return texto.toLowerCase().includes(busqueda.toLowerCase());
		})
	);
	const pendientes = $derived(visibles.filter((movimiento) => !movimiento.conciliado));
	const totalSeleccion = $derived(
		datos.movimientos
			.filter((movimiento) => seleccion.includes(movimiento.id))
			.reduce((suma, movimiento) => suma + movimiento.importe, 0)
	);
	const manual = (movimiento: Movimiento) =>
		!movimiento.recibo_id &&
		(!movimiento.cheque_id || movimiento.tipo === 'egreso') &&
		([...MOVIMIENTOS_MANUALES, 'transferencia'] as string[]).includes(movimiento.tipo);

	async function conciliar(ids: number[], conciliado: boolean, fecha?: string) {
		if (conciliando) return;
		conciliando = true;
		try {
			await conciliarMovimientos({ ids, conciliado, fecha });
			seleccion = seleccion.filter((id) => !ids.includes(id));
			toast.success(conciliado ? 'Conciliado' : 'Marcado como pendiente');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo conciliar'));
		} finally {
			conciliando = false;
		}
	}

	function eliminar(movimiento: Movimiento) {
		confirmarYEjecutar({
			titulo: 'Eliminar movimiento',
			mensaje:
				movimiento.tipo === 'transferencia'
					? 'Se eliminan las dos patas de la transferencia.'
					: movimiento.cheque_id
						? `Se elimina "${movimiento.descripcion}" y el cheque queda anulado.`
						: `Se elimina "${movimiento.descripcion}".`,
			ejecutar: () => eliminarMovimiento(movimiento.id),
			exito: 'Movimiento eliminado'
		});
	}

	function alternar(id: number) {
		seleccion = seleccion.includes(id) ? seleccion.filter((x) => x !== id) : [...seleccion, id];
	}
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<a class="link text-sm text-suave link-hover" href={resolve('finanzas')}>← Tesorería</a>
			<h1 class="titulo-pagina">{cuenta.nombre}</h1>
			<p class="text-sm text-suave">
				{ETIQUETA_TIPO_CUENTA[cuenta.tipo]} en {cuenta.moneda === 'ARS' ? 'pesos' : 'dólares'}
				{#if cuenta.banco}· {cuenta.banco}{/if}
				{#if cuenta.numero}· N° {cuenta.numero}{/if}
				{#if cuenta.cbu}· CBU <span class="font-mono">{cuenta.cbu}</span>{/if}
				{#if cuenta.alias}· Alias {cuenta.alias}{/if}
				{#if !cuenta.activa}<span class="badge badge-sm">Inactiva</span>{/if}
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if esBanco}
				<button class="btn btn-ghost btn-sm" onclick={() => dialogoChequeras?.abrir()}>
					Chequeras
				</button>
			{/if}
			<Can modulo="finanzas" accion="edit">
				<button class="btn btn-ghost btn-sm" onclick={() => dialogoCuenta?.abrir(cuenta)}>
					Editar cuenta
				</button>
				{#if esBanco}
					<a
						class="btn btn-outline btn-sm"
						href={resolve(`finanzas/cuentas/${cuenta.id}/extracto`)}
					>
						Importar extracto
					</a>
				{/if}
			</Can>
			<Can modulo="finanzas" accion="create">
				<button class="btn btn-sm" onclick={() => dialogoMovimiento?.abrir(cuenta.id)}>
					<Icono nombre="mas_simple" /> Movimiento
				</button>
			</Can>
		</div>
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-3">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Saldo hoy según el sistema</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(cuenta.saldo_hoy, cuenta.moneda)}
			</span>
			{#if Math.abs(cuenta.saldo - cuenta.saldo_hoy) >= 0.01}
				<span class="text-xs text-suave">
					Proyectado con cheques diferidos {formatearMoneda(cuenta.saldo, cuenta.moneda)}
				</span>
			{/if}
		</article>
		{#if esBanco}
			<article class="flex flex-col gap-1 seccion">
				<span class="text-sm text-suave">Saldo conciliado</span>
				<span class="text-2xl font-semibold tabular-nums">
					{formatearMoneda(cuenta.saldo_conciliado, cuenta.moneda)}
				</span>
				<span class="text-xs text-suave"> Tiene que coincidir con el extracto del banco </span>
			</article>
			<article class="flex flex-col gap-1 seccion">
				<span class="text-sm text-suave">Pendiente de acreditar o debitar</span>
				<span class="text-2xl font-semibold tabular-nums">
					{formatearMoneda(cuenta.saldo - cuenta.saldo_conciliado, cuenta.moneda)}
				</span>
				<span class="text-xs text-suave">{cuenta.pendientes} movimientos</span>
			</article>
		{/if}
	</section>

	<section class="flex flex-col gap-3 seccion p-0! sm:p-0!">
		<div class="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-5">
			{#if esBanco}
				<div role="tablist" class="tabs-box tabs tabs-sm">
					{#each [['todos', 'Todos'], ['pendientes', 'A conciliar'], ['conciliados', 'Conciliados']] as [valor, etiqueta] (valor)}
						<button
							role="tab"
							class={['tab', filtro === valor && 'tab-active']}
							aria-selected={filtro === valor}
							onclick={() => (filtro = valor as typeof filtro)}
						>
							{etiqueta}
						</button>
					{/each}
				</div>
			{/if}
			<label class="input w-full input-sm sm:w-64">
				<Icono nombre="buscar" class="size-4 opacity-50" />
				<input type="search" placeholder="Buscar concepto o cliente" bind:value={busqueda} />
			</label>
			{#if esBanco && seleccion.length}
				<Can modulo="finanzas" accion="edit">
					<div class="ml-auto flex flex-wrap items-center gap-2">
						<span class="text-sm text-suave">
							{seleccion.length} seleccionados · {formatearMoneda(totalSeleccion, cuenta.moneda)}
						</span>
						<span class="text-sm text-suave">Fecha en el extracto, si es otra:</span>
						<CampoFecha
							class="w-40"
							chico
							aria-label="Fecha en el extracto"
							bind:value={fechaConciliacion}
						/>
						<button
							class="btn btn-primary btn-sm"
							disabled={conciliando}
							onclick={() => conciliar(seleccion, true, fechaConciliacion || undefined)}
						>
							Conciliar
						</button>
					</div>
				</Can>
			{/if}
		</div>
		<Table data={visibles} emptyMessage="No hay movimientos">
			{#snippet header()}
				{#if esBanco}
					<th class="w-0">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							aria-label="Seleccionar pendientes"
							checked={pendientes.length > 0 && pendientes.every((m) => seleccion.includes(m.id))}
							onchange={(event) =>
								(seleccion = event.currentTarget.checked ? pendientes.map((m) => m.id) : [])}
						/>
					</th>
				{/if}
				<th>Fecha</th>
				<th>Concepto</th>
				<th class="text-right">Entrada</th>
				<th class="text-right">Salida</th>
				<th class="text-right">Saldo</th>
				{#if esBanco}<th>Banco</th>{/if}
				<th class="w-0"></th>
			{/snippet}
			{#snippet row(movimiento)}
				{#if esBanco}
					<td>
						{#if !movimiento.conciliado}
							<input
								type="checkbox"
								class="checkbox checkbox-sm"
								aria-label="Seleccionar movimiento"
								checked={seleccion.includes(movimiento.id)}
								onchange={() => alternar(movimiento.id)}
							/>
						{/if}
					</td>
				{/if}
				<td class="whitespace-nowrap text-suave">{formatearFecha(movimiento.fecha)}</td>
				<td>
					<p class="max-w-md truncate">{movimiento.descripcion}</p>
					<p class="secundario">
						{ETIQUETA_MOVIMIENTO[movimiento.tipo]}
						{#if movimiento.recibo_id}
							·
							<a class="link" href={resolve(`finanzas/cobranzas/${movimiento.recibo_id}`)}>
								{movimiento.recibo}
							</a>
						{/if}
					</p>
				</td>
				<td class="numero text-success">
					{movimiento.importe > 0 ? formatearMoneda(movimiento.importe, cuenta.moneda) : ''}
				</td>
				<td class="numero text-error">
					{movimiento.importe < 0 ? formatearMoneda(-movimiento.importe, cuenta.moneda) : ''}
				</td>
				<td class="numero font-medium">{formatearMoneda(movimiento.saldo, cuenta.moneda)}</td>
				{#if esBanco}
					<td class="whitespace-nowrap">
						{#if movimiento.conciliado}
							<span class="badge badge-soft badge-sm badge-success">
								<Icono nombre="check" class="size-3" />
								{formatearFecha(movimiento.fecha_conciliacion)}
							</span>
						{:else}
							<span class="badge badge-soft badge-sm badge-warning">Pendiente</span>
						{/if}
					</td>
				{/if}
				<td>
					<Can modulo="finanzas" accion="edit">
						{#if esBanco || manual(movimiento)}
							<MenuDesplegable
								alFinal
								class="btn btn-square btn-ghost btn-xs"
								titulo="Acciones del movimiento"
							>
								{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
								{#if esBanco}
									{#if movimiento.conciliado}
										<li>
											<button onclick={() => conciliar([movimiento.id], false)}>
												Marcar pendiente
											</button>
										</li>
									{:else}
										<li>
											<button onclick={() => conciliar([movimiento.id], true)}>
												Conciliar con la fecha del movimiento
											</button>
										</li>
									{/if}
								{/if}
								{#if manual(movimiento)}
									<li>
										<button class="text-error" onclick={() => eliminar(movimiento)}>
											Eliminar
										</button>
									</li>
								{/if}
							</MenuDesplegable>
						{/if}
					</Can>
				</td>
			{/snippet}
		</Table>
	</section>
</PageLayout>

<CuentaDialog bind:this={dialogoCuenta} />
<MovimientoDialog bind:this={dialogoMovimiento} {cuentas} />
<ChequerasDialog bind:this={dialogoChequeras} {cuentaId} />
