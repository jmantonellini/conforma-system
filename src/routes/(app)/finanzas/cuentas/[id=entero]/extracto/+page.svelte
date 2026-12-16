<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Can, EncabezadoDetalle, Icono, PageLayout, Seccion, deRuta } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import type { PropuestaExtracto } from '#lib/modulos/finanzas/extractos.server.ts';
	import { aplicarExtracto } from '#lib/modulos/finanzas/extractos.remote.ts';
	import { getCuentas } from '#lib/modulos/finanzas/tesoreria.remote.ts';
	import { ETIQUETA_MOVIMIENTO } from '#lib/modulos/finanzas/tipos.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { formatearFecha, textoFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	type TipoNuevo = 'ingreso' | 'egreso' | 'gasto_bancario' | 'ajuste';
	type Decision = { accion: 'conciliar' | 'crear' | 'omitir'; tipo: TipoNuevo };

	const TIPOS_ENTRADA: TipoNuevo[] = ['ingreso', 'ajuste'];
	const TIPOS_SALIDA: TipoNuevo[] = ['gasto_bancario', 'egreso', 'ajuste'];

	const idRuta = deRuta('/(app)/finanzas/cuentas/[id=entero]/extracto', ({ id }) => id);
	const cuentaId = $derived(idRuta());
	const cuentas = $derived(await getCuentas());
	const cuenta = $derived(cuentas.find((c) => c.id === cuentaId));
	const moneda = $derived(cuenta?.moneda ?? 'ARS');

	let archivo = $state<File | undefined>();
	let leyendo = $state(false);
	let aplicando = $state(false);
	let propuesta = $state<PropuestaExtracto | null>(null);
	let decisiones = $state<Record<string, Decision>>({});

	const pendientes = $derived(propuesta?.lineas.filter((l) => l.estado !== 'importada') ?? []);
	const aCargar = $derived(pendientes.filter((l) => decisiones[l.referencia]?.accion !== 'omitir'));
	const resumen = $derived({
		coinciden: pendientes.filter((l) => decisiones[l.referencia]?.accion === 'conciliar').length,
		nuevas: pendientes.filter((l) => decisiones[l.referencia]?.accion === 'crear').length,
		importadas: (propuesta?.lineas.length ?? 0) - pendientes.length
	});
	const diferenciaInicial = $derived(
		propuesta?.saldoInicial == null ? null : propuesta.saldoInicial - propuesta.saldoSistemaAntes
	);

	async function leer() {
		if (!archivo) {
			toast.error('Elegí el archivo del extracto');
			return;
		}
		leyendo = true;
		propuesta = null;
		try {
			const datos = new FormData();
			datos.set('archivo', archivo);
			const respuesta = await fetch(resolve(`finanzas/cuentas/${cuentaId}/extracto/leer`), {
				method: 'POST',
				body: datos
			});
			const cuerpo = await respuesta.json().catch(() => null);
			if (!respuesta.ok) throw new Error(cuerpo?.message || 'No se pudo leer el extracto');
			propuesta = cuerpo as PropuestaExtracto;
			decisiones = Object.fromEntries(
				propuesta.lineas.map((linea) => [
					linea.referencia,
					{
						accion: linea.estado === 'coincide' ? 'conciliar' : 'crear',
						tipo: linea.tipo ?? (linea.importe > 0 ? 'ingreso' : 'egreso')
					} satisfies Decision
				])
			);
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo leer el extracto'));
		} finally {
			leyendo = false;
		}
	}

	async function aplicar() {
		if (!propuesta || aplicando || !aCargar.length) return;
		aplicando = true;
		try {
			const resultado = await aplicarExtracto({
				cuenta_id: cuentaId,
				lineas: aCargar.map((linea) => {
					const decision = decisiones[linea.referencia];
					return {
						referencia: linea.referencia,
						fecha: linea.fecha,
						descripcion: linea.descripcion,
						importe: linea.importe,
						accion: decision.accion === 'conciliar' ? 'conciliar' : 'crear',
						movimiento_id: decision.accion === 'conciliar' ? linea.movimiento?.id : undefined,
						tipo: decision.accion === 'crear' ? decision.tipo : undefined
					};
				})
			});
			toast.success(
				`${resultado.conciliados} conciliados y ${resultado.creados} movimientos nuevos`
			);
			await goto(resolve(`finanzas/cuentas/${cuentaId}`));
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo importar el extracto'));
		} finally {
			aplicando = false;
		}
	}

	function cambiarAccion(referencia: string, accion: Decision['accion']) {
		decisiones[referencia] = { ...decisiones[referencia], accion };
	}
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo="Importar extracto"
		subtitulo={cuenta?.nombre}
		volver={{ href: `/finanzas/cuentas/${cuentaId}`, etiqueta: cuenta?.nombre ?? 'Cuenta' }}
	/>

	<Can modulo="finanzas" accion="edit">
		<Seccion titulo="Archivo del banco">
			<p class="text-sm text-suave">
				Descargá los movimientos desde el home banking en Excel o CSV. Hace falta que tenga las
				columnas Fecha y Débito/Crédito (o Importe). Cada línea se compara con los movimientos
				pendientes de la cuenta: si coincide se concilia; si no, se carga como movimiento nuevo. Las
				líneas ya importadas se saltean, así que podés volver a subir el mismo período.
			</p>
			<div class="flex flex-wrap items-end gap-grupo">
				<input
					type="file"
					accept=".xlsx,.xls,.csv,.txt"
					class="file-input file-input-sm"
					aria-label="Archivo del extracto"
					onchange={(event) => {
						archivo = event.currentTarget.files?.[0];
						propuesta = null;
					}}
				/>
				<button class="btn btn-sm" onclick={leer} disabled={leyendo || !archivo}>
					{leyendo ? 'Leyendo…' : 'Leer extracto'}
				</button>
			</div>
		</Seccion>

		{#if propuesta}
			<section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<article class="flex flex-col gap-1 seccion">
					<span class="text-sm text-suave">Período</span>
					<span class="font-semibold">
						{textoFecha(propuesta.desde)} al {textoFecha(propuesta.hasta)}
					</span>
					<span class="text-xs text-suave">{propuesta.lineas.length} líneas</span>
				</article>
				<article class="flex flex-col gap-1 seccion">
					<span class="text-sm text-suave">Coinciden con el sistema</span>
					<span class="text-2xl font-semibold tabular-nums">{resumen.coinciden}</span>
					<span class="text-xs text-suave">Se concilian</span>
				</article>
				<article class="flex flex-col gap-1 seccion">
					<span class="text-sm text-suave">Movimientos nuevos</span>
					<span class="text-2xl font-semibold tabular-nums">{resumen.nuevas}</span>
					<span class="text-xs text-suave">Se cargan conciliados</span>
				</article>
				<article class="flex flex-col gap-1 seccion">
					<span class="text-sm text-suave">Saldo final del extracto</span>
					<span class="text-2xl font-semibold tabular-nums">
						{propuesta.saldoFinal == null ? '—' : formatearMoneda(propuesta.saldoFinal, moneda)}
					</span>
					{#if resumen.importadas}
						<span class="text-xs text-suave">{resumen.importadas} líneas ya importadas</span>
					{/if}
				</article>
			</section>

			{#if diferenciaInicial !== null}
				{#if Math.abs(diferenciaInicial) < 0.01}
					<div role="alert" class="alert alert-soft alert-success">
						<Icono nombre="check" />
						<span>
							El saldo al comenzar el extracto ({formatearMoneda(propuesta.saldoInicial, moneda)})
							coincide con el saldo conciliado del sistema.
						</span>
					</div>
				{:else}
					<div role="alert" class="alert alert-soft alert-warning">
						<span>
							El extracto arranca con {formatearMoneda(propuesta.saldoInicial, moneda)} y el saldo conciliado
							del sistema a esa fecha es
							{formatearMoneda(propuesta.saldoSistemaAntes, moneda)} (diferencia
							{formatearMoneda(diferenciaInicial, moneda)}). Revisá el saldo inicial de la cuenta o
							importá primero el extracto anterior.
						</span>
					</div>
				{/if}
			{/if}

			<section class="flex flex-col seccion p-0! sm:p-0!">
				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead>
							<tr>
								<th>Fecha</th>
								<th>Concepto en el banco</th>
								<th class="text-right">Importe</th>
								<th class="text-right">Saldo</th>
								<th>En el sistema</th>
							</tr>
						</thead>
						<tbody>
							{#each propuesta.lineas as linea (linea.referencia)}
								{@const decision = decisiones[linea.referencia]}
								<tr class={[linea.estado === 'importada' && 'opacity-50']}>
									<td class="whitespace-nowrap text-suave">{textoFecha(linea.fecha)}</td>
									<td>
										<p class="max-w-md truncate">{linea.descripcion}</p>
										{#if linea.comprobante}
											<p class="secundario font-mono">{linea.comprobante}</p>
										{/if}
									</td>
									<td class={['numero', linea.importe > 0 ? 'text-success' : 'text-error']}>
										{formatearMoneda(linea.importe, moneda)}
									</td>
									<td class="numero text-suave">
										{linea.saldo == null ? '' : formatearMoneda(linea.saldo, moneda)}
									</td>
									<td class="min-w-64">
										{#if linea.estado === 'importada'}
											<span class="badge badge-soft badge-sm">Ya importada</span>
										{:else if linea.estado === 'coincide' && linea.movimiento}
											<label class="flex items-start gap-2">
												<input
													type="checkbox"
													class="checkbox mt-0.5 checkbox-sm"
													checked={decision.accion === 'conciliar'}
													onchange={(event) =>
														cambiarAccion(
															linea.referencia,
															event.currentTarget.checked ? 'conciliar' : 'crear'
														)}
												/>
												<span class="text-sm">
													Concilia con <span class="font-medium">
														{linea.movimiento.descripcion}
													</span>
													<span class="secundario block">
														{formatearFecha(linea.movimiento.fecha)}
													</span>
												</span>
											</label>
										{/if}
										{#if linea.estado !== 'importada' && decision.accion !== 'conciliar'}
											<select
												class="select mt-1 select-sm"
												aria-label="Qué cargar"
												value={decision.accion === 'omitir' ? 'omitir' : decision.tipo}
												onchange={(event) => {
													const valor = event.currentTarget.value;
													decisiones[linea.referencia] =
														valor === 'omitir'
															? { ...decision, accion: 'omitir' }
															: { accion: 'crear', tipo: valor as TipoNuevo };
												}}
											>
												{#each linea.importe > 0 ? TIPOS_ENTRADA : TIPOS_SALIDA as tipo (tipo)}
													<option value={tipo}>{ETIQUETA_MOVIMIENTO[tipo]}</option>
												{/each}
												<option value="omitir">No cargar</option>
											</select>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div
					class="flex flex-wrap items-center justify-end gap-grupo border-t border-base-300 p-barra"
				>
					<span class="text-sm text-suave">{aCargar.length} líneas para cargar</span>
					<a class="btn btn-ghost btn-sm" href={resolve(`finanzas/cuentas/${cuentaId}`)}>
						Cancelar
					</a>
					<button
						class="btn btn-primary btn-sm"
						onclick={aplicar}
						disabled={aplicando || !aCargar.length}
					>
						{aplicando ? 'Importando…' : 'Importar extracto'}
					</button>
				</div>
			</section>
		{/if}
	</Can>
</PageLayout>
