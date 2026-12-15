<script lang="ts">
	import { FormFieldWrapper, Modal } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { obtenerDatosCuitARCA } from '#lib/modulos/contactos/contactos.remote.ts';
	import { esCuitValido } from '#lib/utils/cuit.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { crearProveedorRapido, getRegimenes } from '../compras.remote';
	import { CONDICIONES_IVA, ETIQUETA_CONDICION_IVA, type CondicionIva } from '../tipos';

	let { alCrear }: { alCrear: (proveedor: { id: number; razon_social: string }) => unknown } =
		$props();

	const regimenes = $derived(await getRegimenes());

	let abierto = $state(false);
	let guardando = $state(false);
	let buscando = $state(false);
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
		buscando = true;
		try {
			const datos = await obtenerDatosCuitARCA(limpio);
			if (datos?.razon_social) razonSocial = datos.razon_social;
			else toast.error('ARCA no devolvió datos para ese CUIT');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo consultar ARCA'));
		} finally {
			buscando = false;
		}
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			const { id } = await crearProveedorRapido({
				cuit,
				razon_social: razonSocial,
				condicion_iva: condicion,
				regimen_ganancias: regimen
			});
			toast.success('Proveedor guardado');
			abierto = false;
			await alCrear({ id, razon_social: razonSocial });
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar el proveedor'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	titulo="Nuevo proveedor"
	accion={{ etiqueta: 'Guardar', form: 'proveedor-rapido', pendiente: guardando }}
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
					disabled={buscando || cuit.replace(/\D/g, '').length !== 11}
					onclick={buscarEnArca}
				>
					{#if buscando}<span class="loading loading-xs loading-spinner"></span>{/if}
					Buscar en ARCA
				</button>
			</div>
		</FormFieldWrapper>
		<FormFieldWrapper label="Razón social" id="proveedor-razon" required>
			<input id="proveedor-razon" class="input" required maxlength="150" bind:value={razonSocial} />
		</FormFieldWrapper>
		<div class="grid gap-4 sm:grid-cols-2">
			<FormFieldWrapper label="Condición frente al IVA" id="proveedor-condicion">
				<select id="proveedor-condicion" class="select" bind:value={condicion}>
					{#each CONDICIONES_IVA as opcion (opcion)}
						<option value={opcion}>{ETIQUETA_CONDICION_IVA[opcion]}</option>
					{/each}
				</select>
			</FormFieldWrapper>
			<FormFieldWrapper
				label="Régimen de Ganancias"
				id="proveedor-regimen"
				ayuda="Para calcular la retención al pagarle"
			>
				<select id="proveedor-regimen" class="select" bind:value={regimen}>
					<option value="">Sin retención</option>
					{#each regimenes.filter((r) => r.activo) as opcion (opcion.id)}
						<option value={opcion.codigo}>{opcion.codigo} · {opcion.descripcion}</option>
					{/each}
				</select>
			</FormFieldWrapper>
		</div>
	</form>
</Modal>
