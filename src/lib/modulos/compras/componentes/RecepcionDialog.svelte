<script lang="ts">
	import { page } from '$app/state';
	import { CampoFecha, FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { MENSAJE_TIPO_CAMBIO, parsearTipoCambio } from '#lib/utils/moneda.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import { formatearDosDecimales, parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { getDolarBNA } from '#lib/modulos/ventas/moneda.remote.ts';
	import { registrarRecepcion } from '../compras.remote';

	type Linea = {
		id: number;
		descripcion: string;
		unidad: string | null;
		unidad_base: string;
		presentacion_id: number | null;
		factor: number;
		cantidad: number;
		cantidad_recibida: number;
		insumo_id: number | null;
	};

	let {
		ordenId,
		lineas,
		moneda,
		depositoId = null
	}: { ordenId: number; lineas: Linea[]; moneda: string; depositoId?: number | null } = $props();

	const empleados = $derived(await getEmpleadosOpciones());
	const depositos = $derived(await getDepositosOpciones());

	let abierto = $state(false);
	let fecha = $state(fechaInput());
	let remito = $state('');
	let observaciones = $state('');
	let recibio = $state('');
	let deposito = $state('');
	let actualizarCostos = $state(false);
	let tipoCambio = $state('');
	const veImportes = $derived(tieneImportes(page.data.user, page.data.permisos, 'compras'));
	const enPesos = $derived(moneda === 'ARS');
	let cantidades = $state<Record<number, string>>({});
	let guardando = $state(false);

	const pendiente = (linea: Linea) => Math.max(0, linea.cantidad - linea.cantidad_recibida);

	export function abrir() {
		fecha = fechaInput();
		remito = '';
		observaciones = '';
		recibio = String(page.data.user?.empleado_id ?? '');
		deposito = String(
			(depositos.find((d) => d.id === depositoId) ?? depositos.find((d) => d.predeterminado))?.id ??
				''
		);
		actualizarCostos = false;
		cantidades = Object.fromEntries(lineas.map((l) => [l.id, String(pendiente(l))]));
		tipoCambio = '';
		abierto = true;
	}

	async function alternarCostos(activar: boolean) {
		actualizarCostos = activar;
		if (!activar || !enPesos || tipoCambio) return;
		const dolar = await getDolarBNA().catch(() => null);
		if (dolar && !tipoCambio) tipoCambio = formatearDosDecimales(dolar.venta);
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		if (!recibio) return toast.error('Indicá quién recibió la mercadería');
		const cambio = parsearTipoCambio(tipoCambio);
		if (actualizarCostos && enPesos && !cambio) return toast.error(MENSAJE_TIPO_CAMBIO);
		guardando = true;
		try {
			await registrarRecepcion({
				orden_id: ordenId,
				fecha,
				remito,
				observaciones,
				recibio_id: Number(recibio),
				deposito_id: deposito ? Number(deposito) : undefined,
				actualizar_costos: actualizarCostos,
				tipo_cambio: actualizarCostos && enPesos ? (cambio ?? undefined) : undefined,
				lineas: lineas.map((l) => ({
					linea_id: l.id,
					cantidad: parsearNumeroDecimal(cantidades[l.id] ?? '') ?? 0
				}))
			});
			toast.success('Recepción registrada');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo registrar la recepción'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Registrar recepción"
	descripcion="Lo que llega de insumos con stock se suma solo al inventario."
	ancho="lg"
	accion={{ etiqueta: 'Registrar', form: 'recepcion-compra', pendiente: guardando }}
>
	<form id="recepcion-compra" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<div class="grid gap-bloque sm:grid-cols-3">
			<FormFieldWrapper label="Fecha" id="recepcion-fecha">
				<CampoFecha id="recepcion-fecha" required bind:value={fecha} />
			</FormFieldWrapper>
			<FormFieldWrapper label="Remito" id="recepcion-remito">
				<input
					id="recepcion-remito"
					class="input font-mono"
					maxlength="60"
					placeholder="0001-00001234"
					bind:value={remito}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper label="Recibió" id="recepcion-recibio">
				<select id="recepcion-recibio" class="select" required bind:value={recibio}>
					<option value="" disabled>Elegir</option>
					{#each empleados as empleado (empleado.id)}
						<option value={String(empleado.id)}>
							{[empleado.nombre, empleado.apellido].filter(Boolean).join(' ')}
						</option>
					{/each}
				</select>
			</FormFieldWrapper>
			{#if depositos.length > 1}
				<FormFieldWrapper label="Depósito" id="recepcion-deposito">
					<select id="recepcion-deposito" class="select" bind:value={deposito}>
						{#each depositos as opcion (opcion.id)}
							<option value={String(opcion.id)}>{opcion.nombre}</option>
						{/each}
					</select>
				</FormFieldWrapper>
			{/if}
		</div>

		<div class="overflow-x-auto">
			<table class="table table-sm">
				<thead>
					<tr>
						<th>Renglón</th>
						<th class="text-right">Pedido</th>
						<th class="text-right">Ya recibido</th>
						<th class="w-32 text-right">Llega ahora</th>
					</tr>
				</thead>
				<tbody>
					{#each lineas as linea (linea.id)}
						<tr>
							<td>
								<p class="max-w-72 truncate">{linea.descripcion}</p>
								{#if !linea.insumo_id}<p class="secundario">No suma stock</p>{/if}
							</td>
							<td class="numero text-suave">{linea.cantidad} {linea.unidad ?? ''}</td>
							<td class="numero text-suave">{linea.cantidad_recibida}</td>
							<td>
								<input
									class="numero input w-full input-sm"
									aria-label={`Cantidad recibida de ${linea.descripcion}`}
									inputmode="decimal"
									bind:value={cantidades[linea.id]}
								/>
								{#if linea.presentacion_id}
									<p class="secundario mt-1 text-right whitespace-nowrap tabular-nums">
										{textoEquivalencia(
											parsearNumeroDecimal(cantidades[linea.id] ?? '') ?? 0,
											linea.factor,
											linea.unidad_base
										)}
									</p>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<FormFieldWrapper label="Observaciones" id="recepcion-observaciones">
			<input
				id="recepcion-observaciones"
				class="input"
				maxlength="500"
				placeholder="Faltantes, roturas, diferencias..."
				bind:value={observaciones}
			/>
		</FormFieldWrapper>

		{#if veImportes}
			<label class="flex items-center gap-grupo text-sm">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					checked={actualizarCostos}
					onchange={(event) => alternarCostos(event.currentTarget.checked)}
				/>
				Actualizar el costo de los insumos con el precio de esta orden
			</label>
			{#if actualizarCostos && enPesos}
				<FormFieldWrapper
					label="Tipo de cambio"
					id="recepcion-tipo-cambio"
					ayuda="Los costos se guardan en dólares, con el flete de cada insumo."
				>
					<input
						id="recepcion-tipo-cambio"
						class="input"
						inputmode="decimal"
						required
						bind:value={tipoCambio}
					/>
				</FormFieldWrapper>
			{/if}
		{/if}
	</form>
</Modal>
