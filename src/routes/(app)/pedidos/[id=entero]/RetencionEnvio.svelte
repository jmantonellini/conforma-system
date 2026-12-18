<script lang="ts">
	import { FormFieldWrapper, Icono, Modal } from '#lib/ui/index.ts';
	import { liberarEnvio, retenerEnvio } from '#lib/modulos/pedidos/pedidos.remote.ts';
	import {
		MOTIVOS_RETENCION_ENVIO,
		type MotivoRetencionEnvio
	} from '#lib/modulos/pedidos/tipos.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { mensajeError } from '#lib/utils/errores.ts';

	type Retencion = {
		motivo: MotivoRetencionEnvio;
		nota: string | null;
		fecha: Date | null;
		por: string | null;
	};

	let {
		pedidoId,
		retencion,
		editable
	}: { pedidoId: number; retencion: Retencion | null; editable: boolean } = $props();

	const MOTIVOS = Object.entries(MOTIVOS_RETENCION_ENVIO) as [MotivoRetencionEnvio, string][];

	let open = $state(false);
	let guardando = $state(false);
	let motivo = $state<MotivoRetencionEnvio>('confirmacion_cliente');
	let nota = $state('');

	export function abrir() {
		motivo = 'confirmacion_cliente';
		nota = '';
		open = true;
	}

	async function retener(evento: SubmitEvent) {
		evento.preventDefault();
		guardando = true;
		try {
			await retenerEnvio({ id: pedidoId, motivo, nota: nota.trim() || undefined });
			open = false;
			toast.success('Envío retenido');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo retener el envío'));
		} finally {
			guardando = false;
		}
	}

	async function liberar() {
		guardando = true;
		try {
			await liberarEnvio(pedidoId);
			toast.success('Envío liberado: queda listo para enviar');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo liberar el envío'));
		} finally {
			guardando = false;
		}
	}
</script>

{#if retencion}
	<div role="alert" class="alert alert-soft alert-warning">
		<Icono nombre="alerta" class="size-5" />
		<div>
			<p class="font-medium">No enviar: {MOTIVOS_RETENCION_ENVIO[retencion.motivo]}</p>
			{#if retencion.nota}<p class="text-sm whitespace-pre-line">{retencion.nota}</p>{/if}
			<p class="text-xs opacity-70">
				Retenido{#if retencion.por}&nbsp;por {retencion.por}{/if}{#if retencion.fecha}&nbsp;el
					{formatearFecha(retencion.fecha)}{/if}
			</p>
		</div>
		{#if editable}
			<button class="btn btn-sm" disabled={guardando} onclick={liberar}>Liberar envío</button>
		{/if}
	</div>
{/if}

<Modal
	bind:open
	titulo="Retener envío"
	descripcion="El pedido queda marcado para no enviar hasta que alguien lo libere."
	accion={{ etiqueta: 'Retener envío', form: 'retener-envio', pendiente: guardando }}
>
	<form id="retener-envio" class="flex flex-col gap-4" onsubmit={retener}>
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-2 text-sm font-medium">Motivo</legend>
			{#each MOTIVOS as [valor, etiqueta] (valor)}
				<label class="label cursor-pointer gap-3 text-base-content">
					<input
						type="radio"
						class="radio radio-sm"
						name="motivo"
						value={valor}
						bind:group={motivo}
					/>
					{etiqueta}
				</label>
			{/each}
		</fieldset>
		<FormFieldWrapper
			id="retener-nota"
			label="Detalle"
			required={motivo === 'otro'}
			ayuda="Lo ve quien vaya a despachar el pedido."
		>
			<textarea
				id="retener-nota"
				class="textarea w-full"
				rows="3"
				maxlength="500"
				required={motivo === 'otro'}
				placeholder="Ej.: el cliente confirma el color el lunes"
				bind:value={nota}></textarea>
		</FormFieldWrapper>
	</form>
</Modal>
