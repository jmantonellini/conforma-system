<script lang="ts">
	import { mensajeServidor } from '#lib/utils/errores.ts';
	import { alEnviar, type Enviable } from '#lib/ui/acciones.ts';
	import { page } from '$app/state';
	import {
		EncabezadoPagina,
		FormErrors,
		FormFieldWrapper,
		Icono,
		MenuDesplegable,
		Modal,
		PageLayout,
		Persona,
		Table
	} from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { fechaRelativa } from '#lib/utils/fechas.ts';
	import { getEmpleadosSinUsuario } from '#lib/modulos/personal/empleados.remote.ts';
	import { getRoles } from '#lib/modulos/configuracion/roles.remote.ts';
	import {
		actualizarUsuario,
		crearUsuario,
		deleteUsuario,
		getUsuarios,
		type UsuarioListado
	} from '#lib/modulos/configuracion/usuarios.remote.ts';

	const conSedes = $derived(!!page.data.user?.con_sedes);
	const usuarios = $derived(await getUsuarios());
	const roles = $derived(await getRoles());
	const libres = $derived(await getEmpleadosSinUsuario());

	let abierto = $state(false);
	let editando = $state<UsuarioListado | null>(null);
	const form = $derived(editando ? actualizarUsuario.for(String(editando.id)) : crearUsuario);
	const empleadosDisponibles = $derived(
		editando?.empleado?.id
			? [editando.empleado as { id: number; nombre: string; apellido: string }, ...libres]
			: libres
	);

	function abrir(usuario: UsuarioListado | null) {
		editando = usuario;
		abierto = true;
	}

	const eliminar = (usuario: UsuarioListado) =>
		confirmarYEjecutar({
			mensaje: `¿Eliminar el usuario ${usuario.username}? Ya no va a poder ingresar.`,
			ejecutar: () => deleteUsuario(usuario.id),
			exito: 'Usuario eliminado'
		});
</script>

{#snippet encabezado()}
	<th>Usuario</th>
	<th>Empleado</th>
	<th>Rol</th>
	<th class="hidden md:table-cell">Último acceso</th>
	<th class="w-0"></th>
{/snippet}
{#snippet fila(usuario: UsuarioListado)}
	<td>
		<button class="enlace-fila font-mono" onclick={() => abrir(usuario)}>{usuario.username}</button>
		{#if usuario.id === page.data.user?.id}<span class="badge badge-ghost badge-xs">Vos</span>{/if}
	</td>
	<td>
		<Persona
			nombre={usuario.empleado?.nombre}
			apellido={usuario.empleado?.apellido}
			vacio="Sin vincular"
		/>
		{#if conSedes}
			{#if usuario.limite_sede === null}
				<p class="secundario">Ve todas las sedes</p>
			{:else if usuario.sede}
				<p class="secundario">{usuario.sede}</p>
			{:else}
				<p class="text-xs text-warning">Sin sede: no ve datos</p>
			{/if}
		{/if}
	</td>
	<td>
		{#if usuario.rol?.nombre}
			<span class="badge badge-soft badge-sm badge-primary">{usuario.rol.nombre}</span>
		{:else}
			<span class="text-tenue">Sin rol</span>
		{/if}
	</td>
	<td class="hidden text-suave md:table-cell">
		{usuario.ultimo_acceso ? fechaRelativa(usuario.ultimo_acceso) : 'Nunca'}
	</td>
	<td>
		<MenuDesplegable alFinal class="btn btn-square btn-ghost btn-sm" titulo="Acciones">
			{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
			<li><button onclick={() => abrir(usuario)}>Editar</button></li>
			{#if usuario.id !== page.data.user?.id}
				<li><button class="text-error" onclick={() => eliminar(usuario)}>Eliminar</button></li>
			{/if}
		</MenuDesplegable>
	</td>
{/snippet}

<PageLayout>
	<EncabezadoPagina
		fijo
		titulo="Usuarios"
		descripcion="Accesos al sistema. Vinculá cada usuario con su empleado para asignarle tareas y trabajos."
	>
		{#snippet acciones()}
			<button class="btn btn-primary btn-sm" onclick={() => abrir(null)}>
				<Icono nombre="mas_simple" /> Nuevo usuario
			</button>
		{/snippet}
	</EncabezadoPagina>

	<div class="card overflow-hidden">
		<Table data={usuarios} header={encabezado} row={fila} emptyMessage="No hay usuarios" />
	</div>
</PageLayout>

<Modal
	bind:open={abierto}
	lateral
	titulo={editando ? `Editar ${editando.username}` : 'Nuevo usuario'}
	descripcion={editando ? 'Dejá la contraseña vacía para mantener la actual.' : undefined}
	alCerrar={() => (editando = null)}
	accion={{
		etiqueta: editando ? 'Guardar cambios' : 'Crear usuario',
		form: 'usuario-form',
		pendiente: !!form.pending
	}}
>
	{#key editando?.id}
		<form
			id="usuario-form"
			{...form.enhance(
				alEnviar<Enviable>({
					exito: () => (editando ? 'Usuario actualizado' : 'Usuario creado'),
					invalido: 'Revisá los datos del usuario',
					error: (causa) => mensajeServidor(causa, 'No se pudo guardar el usuario'),
					despues: (instancia) => {
						instancia.element.reset();
						abierto = false;
					}
				})
			)}
		>
			{#if editando}<input
					{...actualizarUsuario
						.for(String(editando.id))
						.fields.id.as('hidden', String(editando.id))}
				/>{/if}
			<FormFieldWrapper
				id="empleado_id"
				label="Empleado"
				ayuda="Su nombre aparece en el saludo y en las asignaciones."
			>
				<select
					id="empleado_id"
					class="select"
					{...form.fields.empleado_id.as(
						'select',
						editando?.empleado?.id ? String(editando.empleado.id) : ''
					)}
				>
					<option value="">Sin vincular</option>
					{#each empleadosDisponibles as empleado (empleado.id)}
						<option value={String(empleado.id)}>{empleado.nombre} {empleado.apellido}</option>
					{/each}
				</select>
			</FormFieldWrapper>
			<FormFieldWrapper id="username" label="Nombre de usuario" required>
				<input
					id="username"
					class="input"
					autocomplete="off"
					{...form.fields.username.as('text', editando?.username ?? '')}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="password_hash" label="Contraseña" required={!editando}>
				<input
					id="password_hash"
					class="input"
					autocomplete="new-password"
					{...form.fields.password_hash.as('password')}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="rol_id" label="Rol" required>
				<select
					id="rol_id"
					class="select"
					{...form.fields.rol_id.as('select', editando?.rol?.id ? String(editando.rol.id) : '')}
				>
					<option value="">Seleccionar...</option>
					{#each roles as rol (rol.id)}
						<option value={String(rol.id)}>{rol.nombre}</option>
					{/each}
				</select>
			</FormFieldWrapper>
			<FormErrors {form} />
		</form>
	{/key}
</Modal>
