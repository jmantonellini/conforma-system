<script lang="ts">
	import { alEnviar } from '#lib/ui/acciones.ts';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { EncabezadoPagina, FormFieldWrapper, PageLayout } from '#lib/ui/index.ts';
	import {
		actualizarConfiguracionEmpresa,
		getConfiguracionEmpresa,
		getEspacioOcupado
	} from '#lib/modulos/configuracion/configuracion.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import ColorDeMarca from '#lib/modulos/configuracion/componentes/ColorDeMarca.svelte';

	let config = $derived(await getConfiguracionEmpresa());
	const espacio = $derived(await getEspacioOcupado());
	const envioLogo = new Envio();

	const formatearTamano = (bytes: number) => {
		const enGb = bytes >= 1024 ** 3;
		const valor = bytes / (enGb ? 1024 ** 3 : 1024 ** 2);
		return `${valor.toLocaleString('es-AR', { maximumFractionDigits: 1 })} ${enGb ? 'GB' : 'MB'}`;
	};

	async function cambiarLogo(archivo?: File) {
		await envioLogo.intentar({ error: () => 'No se pudo actualizar el logo' }, async () => {
			const cuerpo = new FormData();
			if (archivo) cuerpo.set('logo', archivo);
			const respuesta = await fetch(resolve('configuracion/empresa'), {
				method: archivo ? 'POST' : 'DELETE',
				body: archivo ? cuerpo : undefined
			});
			if (!respuesta.ok) {
				const { error }: { error?: string } = await respuesta.json().catch(() => ({}));
				toast.error(error || 'No se pudo actualizar el logo');
				return;
			}
			toast.success(archivo ? 'Logo actualizado' : 'Logo quitado');
			await refreshAll();
		});
	}
</script>

<PageLayout>
	<div class="max-w-3xl">
		<EncabezadoPagina
			titulo="Datos de la empresa"
			descripcion="Información utilizada en PDFs y documentos."
		/>

		<form
			{...actualizarConfiguracionEmpresa.enhance(alEnviar({ exito: 'Datos actualizados' }))}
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
				<p class="text-sm text-suave">Aparece en el encabezado y en los PDF.</p>
				{#if config.logo_key}
					<img
						src={`${resolve('logo')}?v=${encodeURIComponent(config.logo_key)}`}
						alt="Logo de la empresa"
						class="max-h-24 max-w-xs self-start object-contain"
					/>
				{:else}
					<p class="text-sm text-suave">Sin logo: se muestra la razón social.</p>
				{/if}
				<div class="flex flex-wrap items-center gap-2">
					<input
						type="file"
						accept="image/png,image/jpeg,image/webp"
						aria-label="Elegir logo"
						class="file-input"
						disabled={envioLogo.activo}
						onchange={(e) => {
							const entrada = e.currentTarget;
							const archivo = entrada.files?.[0];
							if (archivo) void cambiarLogo(archivo).then(() => (entrada.value = ''));
						}}
					/>
					{#if config.logo_key}
						<button
							type="button"
							class="btn btn-ghost btn-sm"
							disabled={envioLogo.activo}
							onclick={() => cambiarLogo()}
						>
							Quitar
						</button>
					{/if}
				</div>
			</div>
		</div>

		<ColorDeMarca color={config.color_marca ?? null} hayLogo={!!config.logo_key} />

		<div class="card mt-4">
			<div class="card-body">
				<h2 class="card-title">Archivos</h2>
				<p class="text-sm text-suave">
					{espacio.archivos.toLocaleString('es-AR')} archivos adjuntos ocupan {formatearTamano(
						espacio.bytes
					)}.
				</p>
			</div>
		</div>
	</div>
</PageLayout>
