<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { Modal, FormTexto, FormFecha } from '#lib/ui/index.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { guardarConfigFacturacion } from '../facturas.remote';

	type Config = {
		por_sede: boolean;
		punto_venta: number | null;
		ingresos_brutos: string | null;
		inicio_actividades: Date | null;
	};

	let abierto = $state(false);
	const envio = new Envio();
	let porSede = $state(false);
	let puntoVenta = $state('');
	let ingresosBrutos = $state('');
	let inicio = $state('');

	export function abrir(config: Config) {
		porSede = config.por_sede;
		puntoVenta = config.punto_venta ? String(config.punto_venta) : '';
		ingresosBrutos = config.ingresos_brutos ?? '';
		inicio = config.inicio_actividades ? fechaInput(config.inicio_actividades) : '';
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		await envio.intentar(
			{ exito: 'Datos fiscales guardados', error: 'No se pudieron guardar los datos' },
			async () => {
				await guardarConfigFacturacion({
					punto_venta: porSede ? undefined : Number(puntoVenta),
					ingresos_brutos: ingresosBrutos,
					inicio_actividades: inicio || undefined
				});
				abierto = false;
			}
		);
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Datos de facturación"
	descripcion="Aparecen en cada factura.{porSede
		? ''
		: ' El punto de venta tiene que ser uno de tipo web services dado de alta en ARCA.'}"
	accion={{ etiqueta: 'Guardar', form: 'config-facturacion', pendiente: envio.activo }}
>
	<form id="config-facturacion" onsubmit={guardar}>
		{#if porSede}
			<p class="text-sm text-suave">
				El punto de venta es el de cada sede. Se cambia en Configuración › Sedes.
			</p>
		{:else}
			<FormTexto
				label="Punto de venta"
				ayuda="Uno exclusivo para este sistema."
				required
				class="font-mono"
				inputmode="numeric"
				maxlength={5}
				bind:value={puntoVenta}
			/>
		{/if}
		<div class="grid gap-4 sm:grid-cols-2">
			<FormTexto
				label="Ingresos Brutos"
				ayuda="Vacío = igual al CUIT"
				class="font-mono"
				maxlength={30}
				bind:value={ingresosBrutos}
			/>
			<FormFecha label="Inicio de actividades" bind:value={inicio} />
		</div>
	</form>
</Modal>
