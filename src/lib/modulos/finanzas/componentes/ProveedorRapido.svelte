<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { FormFieldWrapper, Modal, FormTexto, FormSelect } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { obtenerDatosCuitARCA } from '#lib/modulos/contactos/contactos.remote.ts';
	import { esCuitValido } from '#lib/utils/cuit.ts';
	import { crearProveedorRapido, getRegimenes } from '../compras.remote';
	import { CONDICIONES_IVA, ETIQUETA_CONDICION_IVA, type CondicionIva } from '../tipos';

	let { alCrear }: { alCrear: (proveedor: { id: number; razon_social: string }) => unknown } =
		$props();

	const regimenes = $derived(await getRegimenes());

	let abierto = $state(false);
	const envio = new Envio();
	const consultaArca = new Envio();
	let cuit = $state('');
	let razonSocial = $state('');
	let condicion = $state<CondicionIva>('responsable_inscripto');
	let regimen = $state('78');

	export function abrir(texto = '') {
		const digitos = texto.replace(/\D/g, '');
		cuit = digitos.length === 11 ? digitos : '';
		razonSocial = digitos.length === 11 ? '' : texto;
		condicion = 'responsable_inscripto';
		regimen = '78';
		abierto = true;
	}

	async function buscarEnArca() {
		const limpio = cuit.replace(/\D/g, '');
		if (!esCuitValido(limpio)) return toast.error('El CUIT no es válido');
		await consultaArca.intentar({ error: 'No se pudo consultar ARCA' }, async () => {
			const datos = await obtenerDatosCuitARCA(limpio);
			if (datos?.razon_social) razonSocial = datos.razon_social;
			else toast.error('ARCA no devolvió datos para ese CUIT');
		});
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		await envio.intentar({ error: 'No se pudo guardar el proveedor' }, async () => {
			const { id } = await crearProveedorRapido({
				cuit,
				razon_social: razonSocial,
				condicion_iva: condicion,
				regimen_ganancias: regimen
			});
			toast.success('Proveedor guardado');
			abierto = false;
			await alCrear({ id, razon_social: razonSocial });
		});
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Nuevo proveedor"
	accion={{ etiqueta: 'Guardar', form: 'proveedor-rapido', pendiente: envio.activo }}
>
	<form id="proveedor-rapido" onsubmit={guardar}>
		<FormFieldWrapper label="CUIT" id="proveedor-cuit">
			<div class="join w-full">
				<input
					id="proveedor-cuit"
					class="input join-item min-w-0 flex-1 font-mono"
					inputmode="numeric"
					maxlength="13"
					placeholder="30-12345678-9"
					bind:value={cuit}
				/>
				<button
					type="button"
					class="btn join-item"
					disabled={consultaArca.activo || cuit.replace(/\D/g, '').length !== 11}
					onclick={buscarEnArca}
				>
					{#if consultaArca.activo}<span class="loading loading-xs loading-spinner"></span>{/if}
					Buscar en ARCA
				</button>
			</div>
		</FormFieldWrapper>
		<FormTexto label="Razón social" required maxlength={150} bind:value={razonSocial} />
		<div class="grid gap-4 sm:grid-cols-2">
			<FormSelect
				label="Condición frente al IVA"
				bind:value={condicion}
				opciones={CONDICIONES_IVA}
				etiquetas={ETIQUETA_CONDICION_IVA}
			/>
			<FormSelect
				label="Régimen de Ganancias"
				ayuda="Para calcular la retención al pagarle"
				bind:value={regimen}
				vacia="Sin retención"
			>
				{#each regimenes.filter((r) => r.activo) as opcion (opcion.id)}
					<option value={opcion.codigo}>{opcion.codigo} · {opcion.descripcion}</option>
				{/each}
			</FormSelect>
		</div>
	</form>
</Modal>
