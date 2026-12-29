<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { FormTexto, Modal } from '#lib/ui/index.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import type { OrdenEntregaCompleta } from '../consultas.server';
	import { entregarOrden } from '../ordenes.remote';

	let { orden }: { orden: OrdenEntregaCompleta } = $props();

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
	const lineas = $derived(orden.lineas.filter((linea) => linea.cantidad_preparada));
	let abierto = $state(false);
	let guardando = $state(false);
	let recibio = $state('');
	let cantidades = $state<Record<number, string>>({});

	const numero = (texto: string | undefined) => parsearNumeroDecimal(texto ?? '') ?? 0;
	const excedida = $derived(
		lineas.some((linea) => numero(cantidades[linea.id]) > (linea.cantidad_preparada ?? 0))
	);

	export function abrir() {
		recibio = '';
		cantidades = Object.fromEntries(
			orden.lineas.map((linea) => [linea.id, String(linea.cantidad_preparada ?? 0)])
		);
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando) return;
		await intentar(
			{
				exito: 'Entrega registrada',
				error: 'No se pudo registrar la entrega',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				await entregarOrden({
					id: orden.id,
					recibio,
					lineas: orden.lineas.map((linea) => ({
						linea_id: linea.id,
						cantidad: numero(cantidades[linea.id])
					}))
				});
				abierto = false;
			}
		);
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Entregar {orden.codigo}"
	descripcion="Lo que no se entregue vuelve al stock del depósito."
	ancho="lg"
	accion={{
		etiqueta: 'Registrar entrega',
		form: 'entregar-orden',
		pendiente: guardando,
		deshabilitada: !recibio.trim() || excedida
	}}
>
	<form id="entregar-orden" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<FormTexto
			label="Recibió"
			id="entrega-recibio"
			maxlength={120}
			placeholder="Nombre y apellido"
			required
			bind:value={recibio}
		/>
		<ul class="divide-y divide-base-300">
			{#each lineas as linea (linea.id)}
				<li class="flex items-center gap-grupo py-celda">
					<div class="min-w-0 flex-1">
						<p>{linea.nombre}</p>
						<p class="secundario">
							Preparado: {formato.format(linea.cantidad_preparada ?? 0)}
							{linea.unidad}
						</p>
					</div>
					<input
						class={[
							'numero input w-28',
							numero(cantidades[linea.id]) > (linea.cantidad_preparada ?? 0) && 'input-error'
						]}
						aria-label={`Cantidad entregada de ${linea.nombre}`}
						inputmode="decimal"
						bind:value={cantidades[linea.id]}
					/>
				</li>
			{/each}
		</ul>
	</form>
</Modal>
