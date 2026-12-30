<script lang="ts">
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import {
		EncabezadoPagina,
		FormTexto,
		Icono,
		MenuDesplegable,
		Modal,
		PageLayout,
		Table
	} from '#lib/ui/index.ts';
	import { eliminarSede, getSedes, guardarSede } from '#lib/modulos/configuracion/sedes.remote.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';

	type Sede = Awaited<ReturnType<typeof getSedes>>[number];

	const sedes = $derived(await getSedes());

	let abierto = $state(false);
	const envio = new Envio();
	let editando = $state<Sede | null>(null);
	let nombre = $state('');
	let direccion = $state('');
	let puntoVenta = $state('');
	let activo = $state(true);

	function abrir(sede: Sede | null) {
		editando = sede;
		nombre = sede?.nombre ?? '';
		direccion = sede?.direccion ?? '';
		puntoVenta = String(sede?.punto_venta ?? '');
		activo = sede?.activo ?? true;
		abierto = true;
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		await envio.intentar(
			{
				exito: editando ? 'Sede actualizada' : 'Sede creada',
				error: 'No se pudo guardar la sede'
			},
			async () => {
				await guardarSede({
					id: editando?.id,
					nombre,
					direccion,
					punto_venta: puntoVenta.trim() ? Number(puntoVenta) : null,
					activo
				});
				abierto = false;
			}
		);
	}
</script>

{#snippet header()}
	<th>Sede</th>
	<th>Punto de venta</th>
	<th class="hidden md:table-cell">Depósitos</th>
	<th class="hidden text-right md:table-cell">Empleados</th>
	<th>Estado</th>
	<th class="w-0"></th>
{/snippet}

{#snippet row(sede: Sede)}
	<td>
		<button class="enlace-fila" onclick={() => abrir(sede)}>{sede.nombre}</button>
		{#if sede.direccion}<p class="secundario">{sede.direccion}</p>{/if}
	</td>
	<td class="font-mono">{sede.punto_venta ?? '-'}</td>
	<td class="hidden text-suave md:table-cell">{sede.depositos.join(', ') || '-'}</td>
	<td class="numero hidden text-suave md:table-cell">{sede.empleados}</td>
	<td>
		{#if sede.activo}
			<span class="badge badge-soft badge-sm badge-success">Activa</span>
		{:else}
			<span class="badge badge-ghost badge-sm">Inactiva</span>
		{/if}
	</td>
	<td>
		<MenuDesplegable alFinal class="btn btn-square btn-ghost btn-sm" titulo="Acciones">
			{#snippet etiqueta()}<Icono nombre="mas" />{/snippet}
			<li><button onclick={() => abrir(sede)}>Editar</button></li>
			<li>
				<button
					class="text-error"
					onclick={() =>
						confirmarYEjecutar({
							mensaje: `¿Eliminar la sede ${sede.nombre}?`,
							ejecutar: () => eliminarSede(sede.id),
							exito: 'Sede eliminada'
						})}
				>
					Eliminar
				</button>
			</li>
		</MenuDesplegable>
	</td>
{/snippet}

<PageLayout>
	<EncabezadoPagina
		titulo="Sedes"
		descripcion="Para empresas que trabajan desde más de un lugar. Los depósitos y los empleados se asignan a una sede, y cada una puede facturar con su punto de venta."
	>
		{#snippet acciones()}
			<button class="btn btn-primary btn-sm" onclick={() => abrir(null)}>
				<Icono nombre="mas_simple" /> Nueva sede
			</button>
		{/snippet}
	</EncabezadoPagina>

	<div class="card overflow-hidden">
		<Table data={sedes} {header} {row} emptyMessage="No hay sedes" />
	</div>
</PageLayout>

<Modal
	bind:open={abierto}
	titulo={editando ? 'Editar sede' : 'Nueva sede'}
	accion={{
		etiqueta: editando ? 'Guardar cambios' : 'Crear sede',
		form: 'sede-form',
		pendiente: envio.activo,
		deshabilitada: !nombre.trim()
	}}
>
	<form id="sede-form" class="modal-cuerpo" onsubmit={guardar}>
		<div class="grid gap-bloque sm:grid-cols-3">
			<FormTexto
				label="Nombre"
				contenedor="sm:col-span-2"
				required
				maxlength={80}
				placeholder="Córdoba"
				bind:value={nombre}
			/>
			<FormTexto
				label="Punto de venta"
				class="font-mono"
				inputmode="numeric"
				maxlength={5}
				bind:value={puntoVenta}
			/>
		</div>
		<FormTexto
			label="Domicilio"
			ayuda="Sale en las facturas de esta sede, con localidad y provincia."
			maxlength={200}
			bind:value={direccion}
		/>
		{#if editando}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={activo} />
				Activa
			</label>
		{/if}
	</form>
</Modal>
