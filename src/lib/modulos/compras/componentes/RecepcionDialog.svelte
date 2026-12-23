<script lang="ts">
	import { page } from '$app/state';
	import { CampoFecha, FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';
	import { registrarRecepcion } from '../compras.remote';

	type Linea = {
		id: number;
		descripcion: string;
		unidad: string | null;
		cantidad: number;
		cantidad_recibida: number;
		insumo_id: number | null;
	};

	let { ordenId, lineas, moneda }: { ordenId: number; lineas: Linea[]; moneda: string } = $props();

	const empleados = $derived(await getEmpleadosOpciones());
	const depositos = $derived(await getDepositosOpciones());

	let abierto = $state(false);
	let fecha = $state(fechaInput());
	let remito = $state('');
	let observaciones = $state('');
	let recibio = $state('');
	let deposito = $state('');
	let actualizarCostos = $state(false);
	let cantidades = $state<Record<number, string>>({});
	let guardando = $state(false);

	const pendiente = (linea: Linea) => Math.max(0, linea.cantidad - linea.cantidad_recibida);

	export function abrir() {
		fecha = fechaInput();
		remito = '';
		observaciones = '';
		recibio = String(page.data.user?.empleado_id ?? '');
		deposito = String(depositos.find((d) => d.predeterminado)?.id ?? '');
		actualizarCostos = false;
		cantidades = Object.fromEntries(lineas.map((l) => [l.id, String(pendiente(l))]));
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		if (!recibio) return toast.error('Indicá quién recibió la mercadería');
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

		{#if moneda === 'ARS'}
			<label class="flex items-center gap-grupo text-sm">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={actualizarCostos} />
				Actualizar el costo de los insumos con el precio de esta orden
			</label>
		{/if}
	</form>
</Modal>
