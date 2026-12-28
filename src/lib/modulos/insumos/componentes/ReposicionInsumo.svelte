<script lang="ts">
	import { page } from '$app/state';
	import { FormFieldWrapper, Modal, Seccion } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import { getDepositosOpciones } from '../depositos.remote';
	import {
		eliminarReglaReposicion,
		getGruposReposicion,
		getReposicionInsumo,
		guardarGrupoInsumo,
		guardarReglaReposicion
	} from '../reposicion.remote';

	let { insumoId, unidad }: { insumoId: number; unidad: string } = $props();

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 });
	const datos = $derived(await getReposicionInsumo(insumoId));
	const depositos = $derived(await getDepositosOpciones());
	const puedeEditar = $derived(can(page.data.user, page.data.permisos, 'insumos', 'edit'));
	type Regla = (typeof datos.reglas)[number];

	const NUEVO = 'nuevo';

	let guardando = $state(false);
	let reglaAbierta = $state(false);
	let editando = $state<Regla | null>(null);
	let paraGrupo = $state(false);
	let deposito = $state('');
	let minimo = $state('');
	let maximo = $state('');
	let multiplo = $state('');
	const limites = $derived({
		minimo: parsearNumeroDecimal(minimo) ?? 0,
		maximo: parsearNumeroDecimal(maximo) ?? 0,
		multiplo: multiplo.trim() ? (parsearNumeroDecimal(multiplo) ?? 0) : 1
	});
	const reglaValida = $derived(
		limites.minimo > 0 && limites.maximo >= limites.minimo && limites.multiplo > 0
	);

	let grupoAbierto = $state(false);
	let grupo = $state('');
	let nombreGrupo = $state('');
	const grupos = $derived(
		grupoAbierto ? (await getGruposReposicion()).filter((g) => g.unidad_id === datos.unidad_id) : []
	);
	const dejaVacio = $derived(
		!!datos.grupo && !datos.companeros.length && grupo !== String(datos.grupo.id)
	);

	const comoTexto = (valor: number) => formato.format(valor).replaceAll('.', '');

	function abrirRegla(regla: Regla | null) {
		editando = regla;
		paraGrupo = regla ? regla.grupo_id !== null : !!datos.grupo;
		deposito = String(
			regla?.deposito_id ??
				(depositos.find((d) => !datos.reglas.some((r) => r.deposito_id === d.id)) ?? depositos[0])
					?.id ??
				''
		);
		minimo = regla ? comoTexto(regla.minimo) : '';
		maximo = regla ? comoTexto(regla.maximo) : '';
		multiplo = regla && regla.multiplo !== 1 ? comoTexto(regla.multiplo) : '';
		reglaAbierta = true;
	}

	function abrirGrupo() {
		grupo = datos.grupo ? String(datos.grupo.id) : '';
		nombreGrupo = datos.grupo?.nombre ?? '';
		grupoAbierto = true;
	}

	function elegirGrupo(valor: string) {
		grupo = valor;
		nombreGrupo = grupos.find((g) => String(g.id) === valor)?.nombre ?? '';
	}

	async function guardar(evento: SubmitEvent, accion: () => Promise<unknown>, exito: string) {
		evento.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			await accion();
			reglaAbierta = false;
			grupoAbierto = false;
			toast.success(exito);
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar'));
		} finally {
			guardando = false;
		}
	}

	function eliminar() {
		const regla = editando;
		if (!regla) return;
		reglaAbierta = false;
		void confirmarYEjecutar({
			mensaje: '¿Eliminar este mínimo y máximo? Deja de avisar cuando falte stock.',
			ejecutar: () => eliminarReglaReposicion({ id: regla.id, insumo_id: insumoId }),
			exito: 'Mínimo y máximo eliminado'
		});
	}
</script>

{#if puedeEditar || datos.reglas.length}
	<Seccion titulo="Mínimo y máximo">
		{#snippet acciones()}
			{#if puedeEditar}
				<button class="btn btn-outline btn-sm" onclick={() => abrirRegla(null)}>Agregar</button>
			{/if}
		{/snippet}
		{#if datos.reglas.length}
			<ul class="-my-1 divide-y divide-base-300">
				{#each datos.reglas as regla (regla.id)}
					<li class="flex items-center justify-between gap-3 py-2 text-sm">
						<span class="min-w-0 truncate">
							{#if puedeEditar}
								<button class="enlace-fila" onclick={() => abrirRegla(regla)}>
									{depositos.length > 1 ? regla.deposito : 'Stock'}
								</button>
							{:else}
								{depositos.length > 1 ? regla.deposito : 'Stock'}
							{/if}
							{#if regla.grupo_id}<span class="secundario">· todo el grupo</span>{/if}
						</span>
						<span class="shrink-0 text-suave tabular-nums">
							{formato.format(regla.minimo)} a {formato.format(regla.maximo)}
							{unidad}
						</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-suave">
				Cargá un mínimo para que avise cuando falte y aparezca en "A reponer".
			</p>
		{/if}
		{#if puedeEditar || datos.grupo}
			<div class="flex items-start justify-between gap-3 border-t border-base-300 pt-3 text-sm">
				<div class="min-w-0">
					<p>{datos.grupo ? `Grupo ${datos.grupo.nombre}` : 'Sin grupo de reemplazo'}</p>
					<p class="secundario">
						{datos.companeros.length
							? `Junto con ${datos.companeros.map((c) => c.nombre).join(', ')}`
							: 'Para insumos que se reemplazan entre sí y comparten el mínimo'}
					</p>
				</div>
				{#if puedeEditar}
					<button class="btn shrink-0 btn-ghost btn-sm" onclick={abrirGrupo}>Cambiar</button>
				{/if}
			</div>
		{/if}
	</Seccion>
{/if}

<Modal
	bind:open={reglaAbierta}
	titulo="Mínimo y máximo"
	descripcion="Cuando el stock baja del mínimo, se sugiere comprar hasta llegar al máximo."
	accion={{
		etiqueta: 'Guardar',
		form: 'regla-form',
		pendiente: guardando,
		deshabilitada: !reglaValida
	}}
>
	<form
		id="regla-form"
		class="modal-cuerpo"
		onsubmit={(evento) =>
			guardar(
				evento,
				() =>
					guardarReglaReposicion({
						id: editando?.id,
						insumo_id: insumoId,
						para_grupo: paraGrupo,
						deposito_id: Number(deposito) || undefined,
						...limites
					}),
				'Mínimo y máximo guardado'
			)}
	>
		<div class="grid gap-bloque sm:grid-cols-2">
			{#if depositos.length > 1}
				<FormFieldWrapper id="regla-deposito" label="Depósito">
					<select id="regla-deposito" class="select w-full" bind:value={deposito}>
						{#each depositos as opcion (opcion.id)}
							<option value={String(opcion.id)}>{opcion.nombre}</option>
						{/each}
					</select>
				</FormFieldWrapper>
			{/if}
			{#if datos.grupo}
				<FormFieldWrapper id="regla-alcance" label="Se cuenta el stock de">
					<select id="regla-alcance" class="select w-full" bind:value={paraGrupo}>
						<option value={true}>Todo el grupo {datos.grupo.nombre}</option>
						<option value={false}>Solo este insumo</option>
					</select>
				</FormFieldWrapper>
			{/if}
			<FormFieldWrapper id="regla-minimo" label="Mínimo ({unidad})" required>
				<input
					id="regla-minimo"
					class="input w-full"
					inputmode="decimal"
					placeholder="10"
					bind:value={minimo}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper
				id="regla-maximo"
				label="Máximo ({unidad})"
				required
				error={limites.maximo > 0 && limites.maximo < limites.minimo
					? 'No puede ser menor al mínimo'
					: undefined}
			>
				<input
					id="regla-maximo"
					class="input w-full"
					inputmode="decimal"
					placeholder="50"
					bind:value={maximo}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper
				id="regla-multiplo"
				label="Comprar de a ({unidad})"
				ayuda="Opcional. La sugerencia se redondea hacia arriba."
			>
				<input
					id="regla-multiplo"
					class="input w-full"
					inputmode="decimal"
					placeholder="1"
					bind:value={multiplo}
				/>
			</FormFieldWrapper>
		</div>
		{#if editando}
			<button type="button" class="btn self-end btn-ghost text-error btn-sm" onclick={eliminar}>
				Eliminar
			</button>
		{/if}
	</form>
</Modal>

<Modal
	bind:open={grupoAbierto}
	titulo="Grupo de reemplazo"
	descripcion="Los insumos de un grupo se reemplazan entre sí: su stock se suma y comparten el mínimo."
	accion={{
		etiqueta: 'Guardar',
		form: 'grupo-form',
		pendiente: guardando,
		deshabilitada: !!grupo && !nombreGrupo.trim()
	}}
>
	<form
		id="grupo-form"
		class="modal-cuerpo"
		onsubmit={(evento) =>
			guardar(
				evento,
				() =>
					guardarGrupoInsumo({
						insumo_id: insumoId,
						grupo_id: Number(grupo) || null,
						nombre: grupo ? nombreGrupo : ''
					}),
				'Grupo guardado'
			)}
	>
		<FormFieldWrapper id="grupo-elegido" label="Grupo">
			<select id="grupo-elegido" class="select w-full" bind:value={() => grupo, elegirGrupo}>
				<option value="">Sin grupo</option>
				{#each grupos as opcion (opcion.id)}
					<option value={String(opcion.id)}>{opcion.nombre}</option>
				{/each}
				<option value={NUEVO}>Grupo nuevo...</option>
			</select>
		</FormFieldWrapper>
		{#if grupo}
			<FormFieldWrapper id="grupo-nombre" label="Nombre del grupo" required>
				<input
					id="grupo-nombre"
					class="input w-full"
					maxlength="60"
					placeholder="Franela"
					bind:value={nombreGrupo}
				/>
			</FormFieldWrapper>
		{/if}
		{#if dejaVacio}
			<div role="alert" class="alert alert-soft alert-warning">
				Este es el único insumo de {datos.grupo?.nombre}. Al sacarlo se elimina el grupo con sus
				mínimos.
			</div>
		{/if}
	</form>
</Modal>
