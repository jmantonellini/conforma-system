<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import {
		EncabezadoPagina,
		FormFieldWrapper,
		Icono,
		MenuDesplegable,
		Modal,
		PageLayout,
		Table,
		FormSelect,
		FormTexto
	} from '#lib/ui/index.ts';
	import {
		eliminarDeposito,
		getDepositos,
		guardarDeposito,
		marcarDepositoPredeterminado
	} from '#lib/modulos/insumos/depositos.remote.ts';
	import { getSedes } from '#lib/modulos/configuracion/sedes.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';

	type Deposito = Awaited<ReturnType<typeof getDepositos>>[number];

	const [depositos, sedes] = $derived(await Promise.all([getDepositos(), getSedes()]));

	let abierto = $state(false);
	const envio = new Envio();
	let editando = $state<Deposito | null>(null);
	let codigo = $state('');
	let nombre = $state('');
	let direccion = $state('');
	let sede = $state('');
	let activo = $state(true);

	function abrir(deposito: Deposito | null) {
		editando = deposito;
		codigo = deposito?.codigo ?? '';
		nombre = deposito?.nombre ?? '';
		direccion = deposito?.direccion ?? '';
		sede = String(deposito?.sede_id ?? '');
		activo = deposito?.activo ?? true;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		await envio.intentar({ error: 'No se pudo guardar el depósito' }, async () => {
			await guardarDeposito({
				id: editando?.id,
				codigo,
				nombre,
				direccion: direccion.trim() || undefined,
				sede_id: Number(sede) || null,
				activo
			});
			toast.success(editando ? 'Depósito actualizado' : 'Depósito creado');
			abierto = false;
		});
	}

	async function predeterminar(deposito: Deposito) {
		await intentar({ error: 'No se pudo cambiar el depósito predeterminado' }, async () => {
			await marcarDepositoPredeterminado(deposito.id);
			toast.success(`${deposito.nombre} es el depósito predeterminado`);
		});
	}
</script>

{#snippet header()}
	<th>Depósito</th>
	{#if sedes.length}<th>Sede</th>{/if}
	<th class="hidden md:table-cell">Dirección</th>
	<th>Estado</th>
	<th class="w-0"></th>
{/snippet}

{#snippet row(deposito: Deposito)}
	<td>
		<button class="enlace-fila" onclick={() => abrir(deposito)}>{deposito.nombre}</button>
		<p class="secundario font-mono">{deposito.codigo}</p>
	</td>
	{#if sedes.length}<td class="text-suave">{deposito.sede ?? '-'}</td>{/if}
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
		pendiente: envio.activo,
		deshabilitada: !codigo.trim() || !nombre.trim()
	}}
>
	<form id="deposito-form" class="modal-cuerpo" onsubmit={guardar}>
		<div class="grid gap-bloque sm:grid-cols-3">
			<FormTexto
				label="Código"
				asterisco
				class="w-full font-mono uppercase"
				maxlength={12}
				placeholder="CBA"
				bind:value={codigo}
			/>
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
		<FormTexto label="Dirección" class="w-full" maxlength={200} bind:value={direccion} />
		{#if sedes.length}
			<FormSelect
				label="Sede"
				vacia="Sin indicar"
				lista={sedes.filter((s) => s.activo || s.id === editando?.sede_id)}
				bind:value={sede}
			/>
		{/if}
		{#if !editando?.predeterminado}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={activo} />
				Activo
			</label>
		{/if}
	</form>
</Modal>
