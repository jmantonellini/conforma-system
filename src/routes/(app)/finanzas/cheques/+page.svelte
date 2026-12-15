<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		Can,
		EstadoBadge,
		Icono,
		MenuDesplegable,
		PageLayout,
		Table,
		filtrar,
		parametro,
		deRuta
	} from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import ChequeDialog from '#lib/modulos/finanzas/componentes/ChequeDialog.svelte';
	import PestanasCheques from '#lib/modulos/finanzas/componentes/PestanasCheques.svelte';
	import {
		deshacerDeposito,
		getCheques,
		getCuentas,
		getResumenCheques
	} from '#lib/modulos/finanzas/tesoreria.remote.ts';
	import {
		ESTADO_CHEQUE,
		formatearRecibo,
		type EstadoCheque
	} from '#lib/modulos/finanzas/tipos.ts';
	import { diasHasta, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	const VISTAS = [
		{ valor: 'activos', etiqueta: 'En cartera y depositados' },
		{ valor: 'en_cartera', etiqueta: 'En cartera' },
		{ valor: 'depositado', etiqueta: 'Depositados' },
		{ valor: 'acreditado', etiqueta: 'Acreditados' },
		{ valor: 'vendido', etiqueta: 'Vendidos' },
		{ valor: 'rechazado', etiqueta: 'Rechazados' }
	] as const;

	const filtros = deRuta('/(app)/finanzas/cheques', () => ({
		estado: (VISTAS.find((vista) => vista.valor === parametro('estado'))?.valor ?? 'activos') as
			EstadoCheque | 'activos',
		busqueda: parametro('q')
	}));
	const { estado, busqueda } = $derived(filtros());
	const consulta = $derived(getCheques({ estado, busqueda }));
	const [cheques, resumen, cuentas] = $derived(
		await Promise.all([consulta, getResumenCheques(), getCuentas()])
	);

	let dialogo = $state<ChequeDialog>();
	type Cheque = (typeof cheques)[number];

	const total = $derived(cheques.reduce((suma, cheque) => suma + cheque.importe, 0));

	function vencimiento(cheque: Cheque) {
		if (cheque.estado !== 'en_cartera') return null;
		const dias = diasHasta(cheque.fecha_pago);
		if (dias <= 0) return { texto: 'al cobro', clase: 'badge-warning' };
		if (dias <= 7) return { texto: `en ${dias} d`, clase: 'badge-info' };
		return null;
	}

	function deshacer(cheque: Cheque) {
		confirmarYEjecutar({
			titulo: cheque.estado === 'vendido' ? 'Deshacer venta' : 'Deshacer depósito',
			accion: 'Deshacer',
			peligro: false,
			mensaje: 'El cheque vuelve a cartera y se borran sus movimientos en la cuenta.',
			ejecutar: async () => {
				await deshacerDeposito(cheque.id);
				await consulta.refresh();
			},
			exito: 'El cheque volvió a cartera'
		});
	}
</script>

<PageLayout>
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="titulo-pagina">Cheques de terceros</h1>
			<p class="text-sm text-suave">
				Los cheques y e-cheqs que entran con los recibos de los clientes
			</p>
		</div>
		<PestanasCheques actual="terceros" />
	</header>

	<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">En cartera</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(resumen.total, 'ARS')}
			</span>
			<span class="text-xs text-suave">{resumen.cantidad} cheques</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Ya al cobro</span>
			<span class={['text-2xl font-semibold tabular-nums', resumen.al_cobro && 'text-warning']}>
				{resumen.al_cobro}
			</span>
			<span class="text-xs text-suave">Con fecha de pago cumplida</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Próximos 7 días</span>
			<span class="text-2xl font-semibold tabular-nums">{resumen.proximos}</span>
		</article>
		<article class="flex flex-col gap-1 seccion">
			<span class="text-sm text-suave">Depositados sin acreditar</span>
			<span class="text-2xl font-semibold tabular-nums">
				{formatearMoneda(resumen.total_depositado, 'ARS')}
			</span>
			<span class="text-xs text-suave">
				{resumen.depositados} · se acreditan al conciliar el banco
			</span>
		</article>
	</section>

	<section class="flex flex-col gap-3 seccion p-0! sm:p-0!">
		<div class="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-5">
			<select
				class="select w-56 select-sm"
				aria-label="Estado"
				value={estado}
				onchange={(event) =>
					filtrar({
						estado: event.currentTarget.value === 'activos' ? null : event.currentTarget.value
					})}
			>
				{#each VISTAS as vista (vista.valor)}
					<option value={vista.valor}>{vista.etiqueta}</option>
				{/each}
			</select>
			<label class="input w-full input-sm sm:w-72">
				<Icono nombre="buscar" class="size-4 opacity-50" />
				<input
					type="search"
					placeholder="Número, banco, librador o cliente"
					value={busqueda}
					onchange={(event) => filtrar({ q: event.currentTarget.value })}
				/>
			</label>
			<span class="ml-auto text-sm text-suave">
				{cheques.length} cheques · {formatearMoneda(total, 'ARS')}
			</span>
		</div>
		<Table data={cheques} emptyMessage="No hay cheques en esta vista">
			{#snippet header()}
				<th>Cobro</th>
				<th>Cheque</th>
				<th>Cliente</th>
				<th class="text-right">Importe</th>
				<th>Estado</th>
				<th class="w-0"></th>
			{/snippet}
			{#snippet row(cheque)}
				{@const aviso = vencimiento(cheque)}
				<td class="whitespace-nowrap">
					<p>{formatearFecha(cheque.fecha_pago)}</p>
					{#if aviso}<span class={['badge badge-soft badge-xs', aviso.clase]}>
							{aviso.texto}
						</span>{/if}
				</td>
				<td>
					<p class="font-medium">
						{cheque.banco} · <span class="font-mono">{cheque.numero}</span>
						{#if cheque.electronico}<span class="badge badge-soft badge-xs badge-info">
								E-cheq
							</span>{/if}
					</p>
					<p class="secundario">
						{cheque.librador ?? ''}
						{#if cheque.cuit_librador}· {cheque.cuit_librador}{/if}
					</p>
				</td>
				<td>
					{#if cheque.contacto_id}
						<a class="link-hover" href={resolve(`finanzas/clientes/${cheque.contacto_id}`)}>
							{cheque.cliente}
						</a>
					{/if}
					{#if cheque.recibo_id && cheque.recibo_numero}
						<p class="secundario">
							<a class="link" href={resolve(`finanzas/cobranzas/${cheque.recibo_id}`)}>
								{formatearRecibo(cheque.recibo_numero)}
							</a>
						</p>
					{/if}
				</td>
				<td class="numero font-medium">{formatearMoneda(cheque.importe, cheque.moneda)}</td>
				<td>
					<EstadoBadge class="badge-sm" estado={ESTADO_CHEQUE[cheque.estado]} />
					{#if cheque.cuenta}<p class="secundario">{cheque.cuenta}</p>{/if}
					{#if cheque.observaciones}<p class="secundario max-w-48 truncate">
							{cheque.observaciones}
						</p>{/if}
				</td>
				<td>
					<Can modulo="finanzas" accion="edit">
						{#if ['en_cartera', 'depositado', 'vendido'].includes(cheque.estado)}
							<MenuDesplegable
								alFinal
								class="btn btn-square btn-ghost btn-xs"
								titulo="Acciones del cheque"
							>
								{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
								{#if cheque.estado === 'en_cartera'}
									<li>
										<button onclick={() => dialogo?.abrir(cheque, 'depositar')}>Depositar</button>
									</li>
									<li><button onclick={() => dialogo?.abrir(cheque, 'vender')}>Vender</button></li>
								{:else}
									<li>
										<button onclick={() => deshacer(cheque)}>
											Deshacer {cheque.estado === 'vendido' ? 'venta' : 'depósito'}
										</button>
									</li>
								{/if}
								{#if cheque.estado !== 'vendido'}
									<li>
										<button class="text-error" onclick={() => dialogo?.abrir(cheque, 'rechazar')}>
											Registrar rechazo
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

<ChequeDialog bind:this={dialogo} {cuentas} alTerminar={() => consulta.refresh()} />
