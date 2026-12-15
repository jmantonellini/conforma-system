<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		Can,
		EncabezadoDetalle,
		FormActions,
		FormErrors,
		FormFieldWrapper,
		PageLayout,
		Seccion
	} from '#lib/ui/index.ts';
	import FormDireccion from '#lib/ui/FormDireccion.svelte';
	import FormEntregaContacto from '#lib/modulos/contactos/componentes/FormEntregaContacto.svelte';
	import {
		actualizarContacto,
		eliminarContacto,
		obtenerContactos
	} from '#lib/modulos/contactos/contactos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const veImportes = $derived(tieneImportes(data.user, data.permisos, 'contactos'));
	let version = $state(0);
	const form = $derived(actualizarContacto.for(`${data.contacto.id}-${version}`));
	const contacto = $derived(data.contacto);
	let esDistribuidor = $derived(contacto.es_distribuidor ?? false);
	type Rol = 'proveedor' | 'cliente' | 'ninguno';
	const rolBase: Rol = $derived(
		contacto.proveedor ? 'proveedor' : contacto.es_cliente ? 'cliente' : 'ninguno'
	);
	let rol = $derived(rolBase);
	let editando = $state(false);

	async function eliminar() {
		await eliminarContacto(contacto.id).updates(obtenerContactos);
		toast.success('Contacto eliminado');
		goto(resolve('contactos'));
	}
</script>

<PageLayout>
	<form
		{...form.enhance(async (instance) => {
			try {
				if (await instance.submit()) {
					toast.success('Contacto actualizado');
					editando = false;
				}
			} catch {
				toast.error('No se pudo actualizar el contacto');
			}
		})}
		class="flex flex-col gap-pagina"
	>
		<EncabezadoDetalle
			titulo={contacto.razon_social}
			subtitulo={contacto.cuit}
			volver={{ href: '/contactos', etiqueta: 'Contactos' }}
			{editando}
			eliminar={{
				modulo: 'contactos',
				mensaje: `¿Eliminar el contacto ${contacto.razon_social}?`,
				onConfirmar: eliminar
			}}
		>
			{#snippet acciones()}
				<Can modulo="contactos" accion="edit">
					{#if editando}
						<FormActions
							pending={!!form.pending}
							submitText="Guardar cambios"
							onCancel={() => {
								version++;
								rol = rolBase;
								editando = false;
							}}
						/>
					{:else}
						<button type="button" class="btn btn-primary btn-sm" onclick={() => (editando = true)}>
							Editar
						</button>
					{/if}
				</Can>
			{/snippet}
		</EncabezadoDetalle>
		<div class="flex flex-col gap-4 md:flex-row">
			<fieldset class="fieldset seccion">
				<legend class="fieldset-legend">Datos del contacto</legend>
				<div class="grid gap-4 md:grid-cols-3">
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
								{...form.fields.contacto_nombre.as(
									'text',
									contacto.proveedor?.contacto_nombre || ''
								)}
							/>
						</FormFieldWrapper>
						<FormFieldWrapper id="contacto_email" label="Email de compras">
							<input
								class="input"
								disabled={!editando}
								{...form.fields.contacto_email.as(
									'email',
									contacto.proveedor?.contacto_email || ''
								)}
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
	</form>

	<Seccion titulo="Historial de pedidos">
		{#if data.pedidos.length}
			<div class="overflow-x-auto">
				<table class="table table-sm">
					<thead>
						<tr>
							<th>Pedido</th><th>Fecha</th><th>Estado</th>{#if veImportes}<th class="text-right">
									Total
								</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each data.pedidos as pedido (pedido.id)}
							<tr>
								<td>
									<a class="link link-primary" href={resolve(`pedidos/${pedido.id}`)}>
										{pedido.numero_pedido}
									</a>
								</td>
								<td>{pedido.fecha_pedido?.toLocaleDateString('es-AR') || '-'}</td>
								<td><span class="badge badge-sm">{pedido.estado || 'Sin estado'}</span></td>
								{#if veImportes}
									<td class="numero">{formatearMoneda(pedido.precio_total, pedido.moneda)}</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="text-sm text-suave">Todavía no hay pedidos para este contacto.</p>
		{/if}
	</Seccion>
</PageLayout>
