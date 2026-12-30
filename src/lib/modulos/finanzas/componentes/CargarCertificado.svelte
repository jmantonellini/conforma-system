<script lang="ts">
	import { FormFieldWrapper } from '#lib/ui/index.ts';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { mensajeServidor } from '#lib/utils/errores.ts';
	import { cargarCertificado } from '../arca.remote';

	let { conPedido, alCargar }: { conPedido: boolean; alCargar: () => void } = $props();

	const envio = new Envio();
	let certificado = $state<FileList>();
	let clave = $state<FileList>();
	let conClave = $state(false);
	const pideClave = $derived(conClave || !conPedido);

	async function cargar(evento: SubmitEvent) {
		evento.preventDefault();
		const formulario = evento.currentTarget as HTMLFormElement;
		const listo = await envio.intentar(
			{
				exito: 'Certificado cargado',
				error: (causa) => mensajeServidor(causa, 'No se pudo cargar el certificado')
			},
			async () => {
				await cargarCertificado({
					certificado: (await certificado?.[0]?.text()) ?? '',
					clave: pideClave ? ((await clave?.[0]?.text()) ?? '') : ''
				});
			}
		);
		if (!listo) return;
		formulario.reset();
		conClave = false;
		alCargar();
	}
</script>

<form class="flex flex-col gap-bloque" onsubmit={cargar}>
	<div class="grid gap-bloque sm:grid-cols-2">
		<FormFieldWrapper id="arca-certificado" label="Certificado (.crt)" required>
			<input
				id="arca-certificado"
				type="file"
				accept=".crt,.pem,.cer"
				required
				class="file-input w-full"
				bind:files={certificado}
			/>
		</FormFieldWrapper>
		{#if pideClave}
			<FormFieldWrapper
				id="arca-clave"
				label="Clave privada (.key)"
				ayuda={conPedido ? undefined : 'Solo si ya sacaste el certificado por tu cuenta.'}
				required
			>
				<input
					id="arca-clave"
					type="file"
					accept=".key,.pem"
					required
					class="file-input w-full"
					bind:files={clave}
				/>
			</FormFieldWrapper>
		{/if}
	</div>
	<div class="flex flex-wrap items-center justify-between gap-grupo">
		{#if conPedido}
			<label class="label text-sm">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={conClave} />
				Este certificado no salió del pedido de arriba
			</label>
		{/if}
		<button class="btn ml-auto btn-primary btn-sm" disabled={envio.activo}>
			{#if envio.activo}<span class="loading loading-xs loading-spinner"></span>{/if}
			Cargar certificado
		</button>
	</div>
</form>
