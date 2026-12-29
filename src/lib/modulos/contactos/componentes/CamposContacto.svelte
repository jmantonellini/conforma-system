<script lang="ts">
	import { FormErrors, FormSelect, FormTexto, FormFieldWrapper } from '#lib/ui/index.ts';
	import FormDireccion from '#lib/ui/FormDireccion.svelte';
	import CamposProveedor from '#lib/modulos/contactos/componentes/CamposProveedor.svelte';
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
				<FormTexto
					id="razon_social"
					label="Razón social"
					disabled={!editando}
					campo={form.fields.razon_social.as('text', contacto.razon_social)}
					asterisco
				/>
				<FormTexto
					id="nombre"
					label="Nombre"
					disabled={!editando}
					campo={form.fields.nombre.as('text', contacto.nombre || '')}
				/>
				<FormTexto
					id="apellido"
					label="Apellido"
					disabled={!editando}
					campo={form.fields.apellido.as('text', contacto.apellido || '')}
				/>
				<FormTexto
					id="cuit"
					label="CUIT"
					disabled={!editando}
					campo={form.fields.cuit.as('text', contacto.cuit || '')}
				/>
				<FormTexto
					id="dni"
					label="DNI"
					ayuda="Para clientes sin CUIT."
					inputmode="numeric"
					disabled={!editando}
					campo={form.fields.dni.as('text', contacto.dni || '')}
				/>
				<FormTexto
					id="email"
					label="Email"
					disabled={!editando}
					campo={form.fields.email.as('email', contacto.email || '')}
				/>
				<FormTexto
					id="telefono"
					label="Teléfono"
					disabled={!editando}
					campo={form.fields.telefono.as('text', contacto.telefono || '')}
				/>
				<FormSelect
					id="rol"
					label="Rol comercial"
					disabled={!editando}
					campo={form.fields.rol.as('select', rol)}
					onchange={(event) => (rol = event.currentTarget.value as Rol)}
				>
					<option value="ninguno">Sin rol comercial</option>
					<option value="cliente">Cliente</option>
					<option value="proveedor">Proveedor</option>
				</FormSelect>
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
					<FormTexto
						id="porcentaje_compensacion"
						label="Comisión (%)"
						disabled={!editando}
						min="0"
						max="100"
						step="0.01"
						campo={form.fields.porcentaje_compensacion.as(
							'number',
							contacto.porcentaje_compensacion || 0
						)}
					/>
					{#if veImportes}
						<FormTexto
							id="saldo_disponible"
							label="Saldo disponible"
							disabled={!editando}
							min="0"
							step="0.01"
							campo={form.fields.saldo_disponible.as('number', contacto.saldo_disponible || 0)}
						/>
					{/if}
				{/if}
				{#if rol === 'proveedor'}
					<CamposProveedor campos={form.fields} inicial={contacto.proveedor} disabled={!editando} />
				{/if}
			</div>
		</fieldset>
		<FormDireccion {form} initialData={contacto} disabled={!editando} />
	</div>
	<FormEntregaContacto campos={form.fields} inicial={contacto} disabled={!editando} />
	<FormErrors {form} />
</div>
