<script lang="ts">
	import {
		EncabezadoPagina,
		FormFieldWrapper,
		Icono,
		MenuDesplegable,
		Modal,
		PageLayout,
		Table
	} from '#lib/ui/index.ts';
	import {
		eliminarDeposito,
		getDepositos,
		guardarDeposito,
		marcarDepositoPredeterminado
	} from '#lib/modulos/insumos/depositos.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';

	type Deposito = Awaited<ReturnType<typeof getDepositos>>[number];

	const depositos = $derived(await getDepositos());

	let abierto = $state(false);
	let guardando = $state(false);
	let editando = $state<Deposito | null>(null);
	let codigo = $state('');
	let nombre = $state('');
	let direccion = $state('');
	let activo = $state(true);

	function abrir(deposito: Deposito | null) {
		editando = deposito;
		codigo = deposito?.codigo ?? '';
		nombre = deposito?.nombre ?? '';
		direccion = deposito?.direccion ?? '';
		activo = deposito?.activo ?? true;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			await guardarDeposito({
				id: editando?.id,
				codigo,
				nombre,
				direccion: direccion.trim() || undefined,
				activo
			});
			toast.success(editando ? 'Depósito actualizado' : 'Depósito creado');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar el depósito'));
		} finally {
			guardando = false;
		}
	}

	async function predeterminar(deposito: Deposito) {
		try {
			await marcarDepositoPredeterminado(deposito.id);
			toast.success(`${deposito.nombre} es el depósito predeterminado`);
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo cambiar el depósito predeterminado'));
		}
	}
</script>

{#snippet header()}
	<th>Depósito</th>
	<th class="hidden md:table-cell">Dirección</th>
	<th>Estado</th>
	<th class="w-0"></th>
{/snippet}

{#snippet row(deposito: Deposito)}
	<td>
		<button class="enlace-fila" onclick={() => abrir(deposito)}>{deposito.nombre}</button>
		<p class="secundario font-mono">{deposito.codigo}</p>
	</td>
	<td class="hidden text-suave md:table-cell">{deposito.direccion || '-'}</td>
	<td>
		{#if deposito.predeterminado}
			<span class="badge badge-soft badge-sm badge-primary">Predeterminado</span>
		{:else if deposito.activo}
			<span class="badge badge-soft badge-sm badge-success">Activo</span>
		{:else}
			<span class="badge badge-ghost badge-sm">Inactivo</span>
		{/if}
	</td>
	<td>
		<MenuDesplegable alFinal class="btn btn-square btn-ghost btn-sm" titulo="Acciones">
			{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
			<li><button onclick={() => abrir(deposito)}>Editar</button></li>
			{#if !deposito.predeterminado && deposito.activo}
				<li>
					<button onclick={() => predeterminar(deposito)}>Hacer predeterminado</button>
				</li>
			{/if}
			{#if !deposito.predeterminado}
				<li>
					<button
						class="text-error"
						onclick={() =>
							confirmarYEjecutar({
								mensaje: `¿Eliminar el depósito ${deposito.nombre}?`,
								ejecutar: () => eliminarDeposito(deposito.id),
								exito: 'Depósito eliminado'
							})}
					>
						Eliminar
					</button>
				</li>
			{/if}
		</MenuDesplegable>
	</td>
{/snippet}

<PageLayout>
	<EncabezadoPagina
		titulo="Depósitos"
		descripcion="Dónde se guardan los insumos. Las compras y los consumos usan el predeterminado si no se elige otro."
	>
		{#snippet acciones()}
			<button class="btn btn-primary btn-sm" onclick={() => abrir(null)}>
				<Icono nombre="mas_simple" /> Nuevo depósito
			</button>
		{/snippet}
	</EncabezadoPagina>

	<div class="card overflow-hidden">
		<Table data={depositos} {header} {row} emptyMessage="No hay depósitos" />
	</div>
</PageLayout>

<Modal
	bind:open={abierto}
	titulo={editando ? 'Editar depósito' : 'Nuevo depósito'}
	accion={{
		etiqueta: editando ? 'Guardar cambios' : 'Crear depósito',
		form: 'deposito-form',
		pendiente: guardando,
		deshabilitada: !codigo.trim() || !nombre.trim()
	}}
>
	<form id="deposito-form" class="modal-cuerpo" onsubmit={guardar}>
		<div class="grid gap-bloque sm:grid-cols-3">
			<FormFieldWrapper id="deposito-codigo" label="Código" required>
				<input
					id="deposito-codigo"
					class="input w-full font-mono uppercase"
					maxlength="12"
					placeholder="CBA"
					bind:value={codigo}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper class="sm:col-span-2" id="deposito-nombre" label="Nombre" required>
				<input
					id="deposito-nombre"
					class="input w-full"
					maxlength="80"
					placeholder="Sede Córdoba"
					bind:value={nombre}
				/>
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper id="deposito-direccion" label="Dirección">
			<input id="deposito-direccion" class="input w-full" maxlength="200" bind:value={direccion} />
		</FormFieldWrapper>
		{#if !editando?.predeterminado}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={activo} />
				Activo
			</label>
		{/if}
	</form>
</Modal>
