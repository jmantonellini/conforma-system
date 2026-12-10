<script lang="ts">
	import { FormErrors, FormFieldWrapper, Icono, Modal, PageLayout, Table } from '$lib/ui';
	import { toast } from '$lib/ui/toast.svelte';
	import { fechaRelativa } from '$lib/utils/fechas';
	import { TODOS_LOS_MODULOS } from '$lib/modulos/configuracion/modulos';
	import { CATALOGO_PERMISOS } from '$lib/modulos/configuracion/permisos';
	import SelectorModulos from '$lib/modulos/plataforma/componentes/SelectorModulos.svelte';
	import {
		crearEmpresaPlataforma,
		getEmpresasPlataforma,
		guardarModulosEmpresa,
		type EmpresaPlataforma
	} from '$lib/modulos/plataforma/plataforma.remote';

	const empresas = $derived(await getEmpresasPlataforma());

	let creando = $state(false);
	let modulosNueva = $state<string[]>([...TODOS_LOS_MODULOS]);
	let editando = $state<EmpresaPlataforma | null>(null);
	let modulosEdicion = $state<string[]>([]);
	let guardando = $state(false);

	const etiqueta = (modulo: string) =>
		CATALOGO_PERMISOS.find((entrada) => entrada.modulo === modulo)?.etiqueta ?? modulo;

	function abrirNueva() {
		modulosNueva = [...TODOS_LOS_MODULOS];
		creando = true;
	}

	function abrirModulos(empresa: EmpresaPlataforma) {
		modulosEdicion = [...empresa.modulos];
		editando = empresa;
	}

	async function guardarModulos() {
		if (!editando) return;
		guardando = true;
		try {
			await guardarModulosEmpresa({ empresa_id: editando.id, modulos: modulosEdicion });
			toast.success('Módulos actualizados');
			editando = null;
		} catch (error) {
			toast.error(
				(error as { body?: { message?: string } }).body?.message ??
					'No se pudieron guardar los módulos'
			);
		} finally {
			guardando = false;
		}
	}
</script>

{#snippet encabezado()}
	<th>Empresa</th>
	<th class="hidden md:table-cell">Módulos</th>
	<th class="text-right">Usuarios</th>
	<th class="hidden md:table-cell">Último acceso</th>
	<th class="w-0"></th>
{/snippet}
{#snippet fila(empresa: EmpresaPlataforma)}
	<td>
		<div class="font-medium">{empresa.razon_social}</div>
		<div class="text-xs text-base-content/60">
			{empresa.cuit ? `CUIT ${empresa.cuit}` : 'Sin CUIT'} · #{empresa.id}
		</div>
	</td>
	<td class="hidden md:table-cell">
		{#if empresa.modulos.length === TODOS_LOS_MODULOS.length}
			<span class="badge badge-soft badge-sm badge-success">Todos</span>
		{:else}
			<div class="flex flex-wrap gap-1">
				{#each empresa.modulos as modulo (modulo)}
					<span class="badge badge-ghost badge-sm">{etiqueta(modulo)}</span>
				{:else}
					<span class="text-base-content/40">Solo la base</span>
				{/each}
			</div>
		{/if}
	</td>
	<td class="text-right tabular-nums">{empresa.usuarios}</td>
	<td class="hidden text-base-content/70 md:table-cell">
		{empresa.ultimo_acceso ? fechaRelativa(empresa.ultimo_acceso) : 'Nunca'}
	</td>
	<td>
		<button class="btn btn-ghost btn-sm" onclick={() => abrirModulos(empresa)}>Módulos</button>
	</td>
{/snippet}

<PageLayout>
	<header class="encabezado-fijo flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">Empresas</h1>
			<p class="text-sm text-base-content/60">
				Empresas que usan el sistema. Solo vos ves esta pantalla.
			</p>
		</div>
		<button class="btn btn-primary btn-sm" onclick={abrirNueva}>
			<Icono nombre="mas_simple" /> Nueva empresa
		</button>
	</header>

	<div class="card overflow-hidden">
		<Table data={empresas} header={encabezado} row={fila} emptyMessage="No hay empresas" />
	</div>
</PageLayout>

<Modal
	bind:open={creando}
	lateral
	titulo="Nueva empresa"
	descripcion="Se crea con los roles y estados de siempre y con su primer usuario administrador."
	accion={{
		etiqueta: 'Crear empresa',
		form: 'empresa-form',
		pendiente: !!crearEmpresaPlataforma.pending
	}}
>
	<form
		id="empresa-form"
		{...crearEmpresaPlataforma.enhance(async (instancia) => {
			try {
				if (!(await instancia.submit())) return toast.error('Revisá los datos de la empresa');
				toast.success('Empresa creada');
				instancia.element.reset();
				creando = false;
			} catch (error) {
				toast.error(
					(error as { body?: { message?: string } }).body?.message ?? 'No se pudo crear la empresa'
				);
			}
		})}
	>
		<FormFieldWrapper id="razon_social" label="Razón social" required>
			<input
				id="razon_social"
				class="input"
				{...crearEmpresaPlataforma.fields.razon_social.as('text')}
			/>
		</FormFieldWrapper>
		<div class="grid gap-x-3 sm:grid-cols-2">
			<FormFieldWrapper id="cuit" label="CUIT">
				<input
					id="cuit"
					class="input"
					inputmode="numeric"
					{...crearEmpresaPlataforma.fields.cuit.as('text')}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="email" label="Email">
				<input id="email" class="input" {...crearEmpresaPlataforma.fields.email.as('email')} />
			</FormFieldWrapper>
		</div>

		<div class="divider my-2 text-xs text-base-content/60">Administrador</div>
		<div class="grid gap-x-3 sm:grid-cols-2">
			<FormFieldWrapper id="nombre" label="Nombre" required>
				<input id="nombre" class="input" {...crearEmpresaPlataforma.fields.nombre.as('text')} />
			</FormFieldWrapper>
			<FormFieldWrapper id="apellido" label="Apellido">
				<input id="apellido" class="input" {...crearEmpresaPlataforma.fields.apellido.as('text')} />
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper id="username" label="Nombre de usuario" required>
			<input
				id="username"
				class="input"
				autocomplete="off"
				{...crearEmpresaPlataforma.fields.username.as('text')}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper
			id="password"
			label="Contraseña"
			required
			ayuda="Pasásela al cliente para que entre y la cambie."
		>
			<input
				id="password"
				class="input"
				autocomplete="new-password"
				{...crearEmpresaPlataforma.fields.password.as('password')}
			/>
		</FormFieldWrapper>

		<SelectorModulos bind:seleccionados={modulosNueva} />
		<FormErrors form={crearEmpresaPlataforma} />
	</form>
</Modal>

<Modal
	open={!!editando}
	lateral
	titulo={editando ? `Módulos de ${editando.razon_social}` : 'Módulos'}
	descripcion="Lo que se apaga desaparece del menú y deja de responder para todos sus usuarios. Los datos se conservan."
	alCerrar={() => (editando = null)}
	accion={{ etiqueta: 'Guardar módulos', onclick: guardarModulos, pendiente: guardando }}
>
	<SelectorModulos bind:seleccionados={modulosEdicion} />
</Modal>
