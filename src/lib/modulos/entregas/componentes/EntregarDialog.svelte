<script lang="ts">
	import { page } from '$app/state';
	import { intentar } from '#lib/ui/acciones.ts';
	import { Modal } from '#lib/ui/index.ts';
	import type { OrdenEntregaCompleta } from '../consultas.server';
	import { getOrdenEntrega } from '../ordenes.remote';
	import { crearEntrega, enviarEntrega } from '../reparto/envio';
	import type { CargaEntrega, EntregaPendiente } from '../reparto/tipos';
	import FormEntrega from './FormEntrega.svelte';

	let { orden }: { orden: OrdenEntregaCompleta } = $props();

	let abierto = $state(false);
	let guardando = $state(false);
	let completa = $state(false);
	let intento: EntregaPendiente | null = null;

	const lineas = $derived(
		orden.lineas.map(({ id, nombre, unidad, cantidad_preparada }) => ({
			id,
			nombre,
			unidad,
			preparada: cantidad_preparada ?? 0
		}))
	);
	const ESPERA = {
		conexion:
			'No hay conexión con el servidor. Volvé a intentar o usá Reparto, que guarda sin señal.',
		sesion: 'La sesión venció: volvé a ingresar',
		permiso: 'No tenés permiso para entregar'
	};

	export function abrir() {
		intento = null;
		abierto = true;
	}

	async function entregar(carga: CargaEntrega) {
		if (guardando) return;
		await intentar(
			{
				exito: 'Entrega registrada',
				error: 'No se pudo registrar la entrega',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				const nueva = crearEntrega(
					page.data.user.id,
					{ id: orden.id, codigo: orden.codigo, lugar: orden.lugar.nombre },
					carga
				);
				intento = { ...nueva, clave: intento?.clave ?? nueva.clave };
				const resultado = await enviarEntrega(intento);
				if (resultado.tipo === 'espera') throw new Error(ESPERA[resultado.motivo]);
				if (resultado.tipo === 'rechazada') throw new Error(resultado.mensaje);
				await getOrdenEntrega(orden.id).refresh();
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
		deshabilitada: !completa
	}}
>
	<FormEntrega id="entregar-orden" {lineas} bind:completa alEntregar={entregar} />
</Modal>
