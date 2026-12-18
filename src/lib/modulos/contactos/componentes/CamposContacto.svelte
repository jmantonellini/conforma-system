<script lang="ts">
	import { FormErrors, FormFieldWrapper } from '#lib/ui/index.ts';
	import FormDireccion from '#lib/ui/FormDireccion.svelte';
	import FormEntregaContacto from '#lib/modulos/contactos/componentes/FormEntregaContacto.svelte';
	import type {
		actualizarContacto,
		obtenerContactoPorId
	} from '#lib/modulos/contactos/contactos.remote.ts';

	type Rol = 'proveedor' | 'cliente' | 'ninguno';

	let {
		form,
		contacto,
		editando = true,
		veImportes
	}: {
		form: ReturnType<typeof actualizarContacto.for>;
		contacto: Awaited<ReturnType<typeof obtenerContactoPorId>>;
		editando?: boolean;
		veImportes: boolean;
	} = $props();

	let esDistribuidor = $derived(contacto.es_distribuidor ?? false);
	let rol = $derived<Rol>(
		contacto.proveedor ? 'proveedor' : contacto.es_cliente ? 'cliente' : 'ninguno'
	);
</script>

<div class="@container flex flex-col gap-4">
	<div class="flex flex-col gap-4 @5xl:flex-row">
		<fieldset class="fieldset seccion">
			<legend class="fieldset-legend">Datos del contacto</legend>
			<div class="grid gap-4 @2xl:grid-cols-3">
				<input {...form.fields.id.as('hidden', String(contacto.id))} />
				<FormFieldWrapper id="razon_social" label="Razón social" required>
					<input
						class="input"
						disabled={!editando}
						{...form.fields.razon_social.as('text', contacto.razon_social)}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="nombre" label="Nombre">
					<input
						class="input"
						disabled={!editando}
						{...form.fields.nombre.as('text', contacto.nombre || '')}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="apellido" label="Apellido">
					<input
						class="input"
						disabled={!editando}
						{...form.fields.apellido.as('text', contacto.apellido || '')}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="cuit" label="CUIT">
					<input
						class="input"
						disabled={!editando}
						{...form.fields.cuit.as('text', contacto.cuit || '')}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="dni" label="DNI" ayuda="Para clientes sin CUIT.">
					<input
						id="dni"
						class="input"
						inputmode="numeric"
						disabled={!editando}
						{...form.fields.dni.as('text', contacto.dni || '')}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="email" label="Email">
					<input
						class="input"
						disabled={!editando}
						{...form.fields.email.as('email', contacto.email || '')}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="telefono" label="Teléfono">
					<input
						class="input"
						disabled={!editando}
						{...form.fields.telefono.as('text', contacto.telefono || '')}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="rol" label="Rol comercial">
					<select
						class="select"
						disabled={!editando}
						{...form.fields.rol.as('select', rol)}
						onchange={(event) => (rol = event.currentTarget.value as Rol)}
					>
						<option value="ninguno">Sin rol comercial</option>
						<option value="cliente">Cliente</option>
						<option value="proveedor">Proveedor</option>
					</select>
				</FormFieldWrapper>
				<FormFieldWrapper id="es_distribuidor" label="Distribuidor">
					<label class="label cursor-pointer justify-start gap-3">
						<input
							class="checkbox checkbox-primary"
							{...form.fields.es_distribuidor.as('checkbox')}
							disabled={!editando}
							checked={esDistribuidor}
							onchange={(event) => (esDistribuidor = event.currentTarget.checked)}
						/>
						<span>Es distribuidor</span>
					</label>
				</FormFieldWrapper>
				{#if esDistribuidor}
					<FormFieldWrapper id="porcentaje_compensacion" label="Comisión (%)">
						<input
							class="input"
							disabled={!editando}
							min="0"
							max="100"
							step="0.01"
							{...form.fields.porcentaje_compensacion.as(
								'number',
								contacto.porcentaje_compensacion || 0
							)}
						/>
					</FormFieldWrapper>
					{#if veImportes}
						<FormFieldWrapper id="saldo_disponible" label="Saldo disponible">
							<input
								class="input"
								disabled={!editando}
								min="0"
								step="0.01"
								{...form.fields.saldo_disponible.as('number', contacto.saldo_disponible || 0)}
							/>
						</FormFieldWrapper>
					{/if}
				{/if}
				{#if rol === 'proveedor'}
					<FormFieldWrapper id="codigo" label="Código de proveedor">
						<input
							class="input"
							disabled={!editando}
							{...form.fields.codigo.as('text', contacto.proveedor?.codigo || '')}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="contacto_nombre" label="Contacto de compras">
						<input
							class="input"
							disabled={!editando}
							{...form.fields.contacto_nombre.as('text', contacto.proveedor?.contacto_nombre || '')}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="contacto_email" label="Email de compras">
						<input
							class="input"
							disabled={!editando}
							{...form.fields.contacto_email.as('email', contacto.proveedor?.contacto_email || '')}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="contacto_telefono" label="Teléfono de compras">
						<input
							class="input"
							disabled={!editando}
							{...form.fields.contacto_telefono.as(
								'text',
								contacto.proveedor?.contacto_telefono || ''
							)}
						/>
					</FormFieldWrapper>
					<FormFieldWrapper id="condiciones_pago" label="Condiciones de pago">
						<input
							class="input"
							disabled={!editando}
							{...form.fields.condiciones_pago.as(
								'text',
								contacto.proveedor?.condiciones_pago || ''
							)}
						/>
					</FormFieldWrapper>
				{/if}
			</div>
		</fieldset>
		<FormDireccion {form} initialData={contacto} disabled={!editando} />
	</div>
	<FormEntregaContacto campos={form.fields} inicial={contacto} disabled={!editando} />
	<FormErrors {form} />
</div>
