<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { EncabezadoPagina, FormFieldWrapper, PageLayout } from '#lib/ui/index.ts';
	import {
		actualizarConfiguracionEmpresa,
		getConfiguracionEmpresa
	} from '#lib/modulos/configuracion/configuracion.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';

	let config = $derived(await getConfiguracionEmpresa());
	let logoInput: HTMLInputElement;

	async function subirLogo() {
		const file = logoInput?.files?.[0];
		if (!file) return;
		const body = new FormData();
		body.set('logo', file);
		const response = await fetch('/configuracion/empresa', { method: 'POST', body });
		if (!response.ok) return toast.error('No se pudo subir el logo');
		toast.success('Logo actualizado');
		await refreshAll();
	}
</script>

<PageLayout>
	<div class="max-w-3xl">
		<EncabezadoPagina
			titulo="Datos de la empresa"
			descripcion="Información utilizada en PDFs y documentos."
		/>

		<form
			{...actualizarConfiguracionEmpresa.enhance(async (instance) => {
				if (await instance.submit()) toast.success('Datos actualizados');
			})}
			class="card mt-6"
		>
			<div class="card-body">
				<div class="grid gap-4 md:grid-cols-2">
					<FormFieldWrapper id="razon_social" label="Razón social" required>
						<input
							class="input"
							{...actualizarConfiguracionEmpresa.fields.razon_social.as(
								'text',
								config.razon_social
							)}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="cuit" label="CUIT">
						<input
							class="input"
							{...actualizarConfiguracionEmpresa.fields.cuit.as('text', config.cuit || '')}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="telefono" label="Teléfono">
						<input
							class="input"
							{...actualizarConfiguracionEmpresa.fields.telefono.as('text', config.telefono || '')}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="email" label="Email">
						<input
							class="input"
							{...actualizarConfiguracionEmpresa.fields.email.as('email', config.email || '')}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="direccion" label="Dirección" class="md:col-span-2">
						<input
							class="input"
							{...actualizarConfiguracionEmpresa.fields.direccion.as(
								'text',
								config.direccion || ''
							)}
						/>
					</FormFieldWrapper>
				</div>
				<div class="flex justify-end">
					<button
						class="btn btn-primary btn-sm"
						disabled={!!actualizarConfiguracionEmpresa.pending}
					>
						Guardar datos
					</button>
				</div>
			</div>
		</form>

		<div class="card mt-4">
			<div class="card-body">
				<h2 class="card-title">Logo</h2>
				{#if config.logo_url}<img
						src={config.logo_url}
						alt="Logo de la empresa"
						class="max-h-24 max-w-xs object-contain"
					/>{/if}
				<input
					bind:this={logoInput}
					type="file"
					accept="image/png,image/jpeg,image/webp"
					class="file-input"
					onchange={subirLogo}
				/>
			</div>
		</div>
	</div>
</PageLayout>
