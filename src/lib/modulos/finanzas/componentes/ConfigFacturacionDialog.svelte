<script lang="ts">
	import { FormFieldWrapper, Modal, CampoFecha } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { guardarConfigFacturacion } from '../facturas.remote';

	type Config = {
		punto_venta: number | null;
		ingresos_brutos: string | null;
		inicio_actividades: Date | null;
	};

	let abierto = $state(false);
	let guardando = $state(false);
	let puntoVenta = $state('');
	let ingresosBrutos = $state('');
	let inicio = $state('');

	export function abrir(config: Config) {
		puntoVenta = config.punto_venta ? String(config.punto_venta) : '';
		ingresosBrutos = config.ingresos_brutos ?? '';
		inicio = config.inicio_actividades ? fechaInput(config.inicio_actividades) : '';
		abierto = true;
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			await guardarConfigFacturacion({
				punto_venta: Number(puntoVenta),
				ingresos_brutos: ingresosBrutos,
				inicio_actividades: inicio || undefined
			});
			toast.success('Datos fiscales guardados');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudieron guardar los datos'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Datos de facturación"
	descripcion="Aparecen en cada factura. El punto de venta tiene que ser uno de tipo web services dado de alta en ARCA."
	accion={{ etiqueta: 'Guardar', form: 'config-facturacion', pendiente: guardando }}
>
	<form id="config-facturacion" onsubmit={guardar}>
		<FormFieldWrapper
			label="Punto de venta"
			id="config-pv"
			required
			ayuda="El 5 es el del sistema; el 4 es el de Manager."
		>
			<input
				id="config-pv"
				class="input font-mono"
				inputmode="numeric"
				required
				maxlength="5"
				bind:value={puntoVenta}
			/>
		</FormFieldWrapper>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper label="Ingresos Brutos" id="config-iibb" ayuda="Vacío = igual al CUIT">
				<input
					id="config-iibb"
					class="input font-mono"
					maxlength="30"
					bind:value={ingresosBrutos}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper label="Inicio de actividades" id="config-inicio">
				<CampoFecha id="config-inicio" bind:value={inicio} />
			</FormFieldWrapper>
		</div>
	</form>
</Modal>
