<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { FormTexto, Icono, MenuDesplegable, Modal, Seccion, Table } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { eliminarEstructura, getEstructura, guardarEstructura } from '../personal.remote';
	import type { TipoEstructura } from '../tipos';

	let { tipo }: { tipo: TipoEstructura } = $props();

	const TEXTOS = {
		departamentos: { titulo: 'Departamentos', singular: 'departamento', filtro: 'departamento' },
		puestos: { titulo: 'Puestos', singular: 'puesto', filtro: 'puesto' }
	} as const;

	const uid = $props.id();
	const textos = $derived(TEXTOS[tipo]);
	const filas = $derived(await getEstructura(tipo));
	type Fila = (typeof filas)[number];
	const puedeEditar = $derived(can(page.data.user, page.data.permisos, 'personal', 'edit'));

	const envio = new Envio();
	let abierto = $state(false);
	let editando = $state<Fila | null>(null);
	let nombre = $state('');
	let activo = $state(true);

	function abrir(fila: Fila | null) {
		editando = fila;
		nombre = fila?.nombre ?? '';
		activo = fila?.activo ?? true;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		await envio.intentar({ error: `No se pudo guardar el ${textos.singular}` }, async () => {
			await guardarEstructura({ tipo, datos: { id: editando?.id, nombre, activo } }).updates(
				getEstructura
			);
			toast.success('Guardado');
			abierto = false;
		});
	}
</script>

{#snippet header()}
	<th>Nombre</th>
	<th class="text-right">Empleados</th>
	<th>Estado</th>
	{#if puedeEditar}<th class="w-0"></th>{/if}
{/snippet}

{#snippet row(fila: Fila)}
	<td>
		{#if puedeEditar}
			<button class="enlace-fila text-left" onclick={() => abrir(fila)}>{fila.nombre}</button>
		{:else}
			<span class="font-medium">{fila.nombre}</span>
		{/if}
	</td>
	<td class="numero">
		{#if fila.empleados}
			<a class="link link-primary" href={resolve(`personal?${textos.filtro}=${fila.id}`)}>
				{fila.empleados}
			</a>
		{:else}
			0
		{/if}
	</td>
	<td>
		<span class={['badge badge-sm', fila.activo ? 'badge-soft badge-success' : 'badge-ghost']}>
			{fila.activo ? 'Activo' : 'Inactivo'}
		</span>
	</td>
	{#if puedeEditar}
		<td>
			<MenuDesplegable alFinal class="btn btn-square btn-ghost btn-sm" titulo="Acciones">
				{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
				<li><button onclick={() => abrir(fila)}>Editar</button></li>
				<li>
					<button
						class="text-error"
						onclick={() =>
							confirmarYEjecutar({
								mensaje: `¿Eliminar el ${textos.singular} ${fila.nombre}?`,
								ejecutar: () => eliminarEstructura({ tipo, id: fila.id }).updates(getEstructura),
								exito: 'Eliminado'
							})}
					>
						Eliminar
					</button>
				</li>
			</MenuDesplegable>
		</td>
	{/if}
{/snippet}

<Seccion titulo={textos.titulo} sinRelleno>
	{#snippet acciones()}
		{#if puedeEditar}
			<button class="btn btn-sm" onclick={() => abrir(null)}>
				<Icono nombre="mas_simple" /> Nuevo {textos.singular}
			</button>
		{/if}
	{/snippet}
	<Table data={filas} {header} {row} emptyMessage="Todavía no hay {tipo}" />
</Seccion>

<Modal
	bind:open={abierto}
	ancho="sm"
	titulo={editando ? `Editar ${textos.singular}` : `Nuevo ${textos.singular}`}
	accion={{
		etiqueta: editando ? 'Guardar cambios' : `Crear ${textos.singular}`,
		form: `${uid}-form`,
		pendiente: envio.activo,
		deshabilitada: !nombre.trim()
	}}
>
	<form id="{uid}-form" class="flex flex-col gap-bloque" onsubmit={guardar}>
		<FormTexto label="Nombre" maxlength={80} bind:value={nombre} required />
		{#if editando}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={activo} />
				Activo
			</label>
		{/if}
	</form>
</Modal>
