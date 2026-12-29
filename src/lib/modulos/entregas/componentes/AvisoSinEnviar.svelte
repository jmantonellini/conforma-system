<script lang="ts">
	import { resolve } from '$app/paths';
	import { Icono } from '#lib/ui/index.ts';
	import { almacenReparto } from '../reparto/almacen';

	let sinEnviar = $state(0);

	$effect(() => {
		almacenReparto.pendientes().then(
			(pendientes) => (sinEnviar = pendientes.length),
			() => {}
		);
	});
</script>

{#if sinEnviar}
	<div class="p-pagina pb-0">
		<div role="alert" class="alert alert-soft alert-warning">
			<Icono nombre="alerta" />
			<span class="text-base-content">
				{sinEnviar === 1 ? 'Hay 1 entrega' : `Hay ${sinEnviar} entregas`} sin enviar en este equipo.
			</span>
			<a class="btn btn-sm" href={resolve('reparto')} data-sveltekit-reload>Ver en Reparto</a>
		</div>
	</div>
{/if}
