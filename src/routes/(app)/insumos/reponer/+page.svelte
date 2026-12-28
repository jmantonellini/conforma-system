<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FiltroOpciones, Listado, parametro } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { crearOrdenesReposicion, getReposicion } from '#lib/modulos/insumos/reposicion.remote.ts';
	import {
		bultosPara,
		ESTADOS_REPOSICION,
		type EstadoReposicion
	} from '#lib/modulos/insumos/reposicion.ts';
	import { textoPresentacion } from '#lib/modulos/insumos/presentaciones.ts';
	import { contienePalabras } from '#lib/utils/busqueda.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';

	const COLORES: Record<EstadoReposicion, string> = {
		reponer: 'badge-error',
		pedido: 'badge-info',
		cubierto: 'badge-success'
	};
	const TODOS = 'todos';

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
	const reglas = $derived(await getReposicion());
	type Regla = (typeof reglas)[number];

	const estado = $derived(parametro('estado', 'reponer'));
	const depositoId = $derived(Number(parametro('deposito')) || null);
	const busqueda = $derived(parametro('search'));
	const depositos = $derived(
		Array.from(new Map(reglas.map((regla) => [regla.deposito_id, regla.deposito])))
	);
	const variosDepositos = $derived(depositos.length > 1);
	const visibles = $derived(
		reglas.filter(
			(regla) =>
				(estado === TODOS || regla.estado === estado) &&
				(!depositoId || regla.deposito_id === depositoId) &&
				contienePalabras(
					[regla.nombre, ...regla.opciones.map((o) => `${o.codigo} ${o.nombre}`)].join(' '),
					busqueda
				)
		)
	);
	const puedeComprar = $derived(can(page.data.user, page.data.permisos, 'compras', 'create'));

	let elegidas = $state<Record<number, boolean>>({});
	let cantidades = $state<Record<number, string>>({});
	let insumosElegidos = $state<Record<number, string>>({});
	let creando = $state(false);

	const insumoDe = (regla: Regla) =>
		regla.opciones.find((o) => String(o.id) === insumosElegidos[regla.id]) ?? regla.opciones[0];
	const textoCantidad = (regla: Regla) =>
		cantidades[regla.id] ??
		(regla.sugerido ? formato.format(regla.sugerido).replaceAll('.', '') : '');
	const cantidadDe = (regla: Regla) => parsearNumeroDecimal(textoCantidad(regla)) ?? 0;
	const pedible = (regla: Regla) => !!insumoDe(regla).proveedor_id && cantidadDe(regla) > 0;
	const pedibles = $derived(visibles.filter(pedible));
	const marcadas = $derived(pedibles.filter((regla) => elegidas[regla.id]));

	function marcarTodas(marcar: boolean) {
		elegidas = marcar ? Object.fromEntries(pedibles.map((regla) => [regla.id, true])) : {};
	}

	async function crear() {
		if (creando || !marcadas.length) return;
		creando = true;
		try {
			const { ordenes } = await crearOrdenesReposicion(
				marcadas.map((regla) => ({
					regla_id: regla.id,
					insumo_id: insumoDe(regla).id,
					cantidad: cantidadDe(regla)
				}))
			);
			elegidas = {};
			cantidades = {};
			toast.success(
				ordenes.length === 1
					? `${ordenes[0].codigo} creada en borrador`
					: `${ordenes.length} órdenes creadas en borrador, una por proveedor`
			);
			await goto(
				ordenes.length === 1
					? resolve(`compras/${ordenes[0].id}`)
					: resolve('compras?estado=borrador')
			);
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudieron crear las órdenes'));
		} finally {
			creando = false;
		}
	}
</script>

<Listado
	titulo="A reponer"
	datos={visibles}
	buscar="Código, descripción, marca, variante..."
	vacio={reglas.length
		? 'No hay insumos para estos filtros'
		: 'Cargá el mínimo y el máximo en la ficha de cada insumo'}
>
	{#snippet acciones()}
		<a class="btn btn-sm" href={resolve('insumos')}>Insumos</a>
		{#if puedeComprar}
			<button class="btn btn-primary btn-sm" disabled={!marcadas.length || creando} onclick={crear}>
				{#if creando}<span class="loading loading-xs loading-spinner"></span>{/if}
				Crear órdenes de compra{marcadas.length ? ` (${marcadas.length})` : ''}
			</button>
		{/if}
	{/snippet}
	{#snippet filtros()}
		<FiltroOpciones
			etiqueta="Mostrar"
			clave="estado"
			multiple={false}
			opciones={[
				...Object.entries(ESTADOS_REPOSICION).map(([valor, etiqueta]) => ({ valor, etiqueta })),
				{ valor: TODOS, etiqueta: 'Todos' }
			]}
		/>
		{#if variosDepositos}
			<FiltroOpciones
				etiqueta="Depósito"
				clave="deposito"
				multiple={false}
				opciones={depositos.map(([id, nombre]) => ({ valor: String(id), etiqueta: nombre }))}
			/>
		{/if}
	{/snippet}
	{#snippet header()}
		{#if puedeComprar}
			<th class="w-0">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					aria-label="Elegir todos"
					checked={!!pedibles.length && marcadas.length === pedibles.length}
					disabled={!pedibles.length}
					onchange={(evento) => marcarTodas(evento.currentTarget.checked)}
				/>
			</th>
		{/if}
		<th>Insumo</th>
		{#if variosDepositos}<th>Depósito</th>{/if}
		<th>Estado</th>
		<th class="text-right">Stock</th>
		<th class="text-right">Mín. / máx.</th>
		<th class="text-right">En camino</th>
		<th>Pedir</th>
		<th>Proveedor</th>
	{/snippet}
	{#snippet row(regla: Regla)}
		{@const insumo = insumoDe(regla)}
		{#if puedeComprar}
			<td>
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					aria-label="Elegir {regla.nombre}"
					disabled={!pedible(regla)}
					checked={pedible(regla) && !!elegidas[regla.id]}
					onchange={(evento) => (elegidas[regla.id] = evento.currentTarget.checked)}
				/>
			</td>
		{/if}
		<td class="max-w-72 min-w-44">
			<a class="enlace-fila block truncate" href={resolve(`insumos/${insumo.id}`)}>
				{regla.nombre}
			</a>
			{#if regla.grupo && regla.opciones.length > 1}
				<select
					class="select mt-1 w-full select-sm"
					aria-label="Insumo a pedir de {regla.nombre}"
					value={String(insumo.id)}
					onchange={(evento) => (insumosElegidos[regla.id] = evento.currentTarget.value)}
				>
					{#each regla.opciones as opcion (opcion.id)}
						<option value={String(opcion.id)}>{opcion.codigo} · {opcion.nombre}</option>
					{/each}
				</select>
			{:else}
				<p class="secundario font-mono">{insumo.codigo}</p>
			{/if}
		</td>
		{#if variosDepositos}<td class="text-suave">{regla.deposito}</td>{/if}
		<td>
			<span class={['badge badge-soft badge-sm whitespace-nowrap', COLORES[regla.estado]]}>
				{ESTADOS_REPOSICION[regla.estado]}
			</span>
		</td>
		<td class="numero">
			<span class={['font-medium', regla.stock < regla.minimo && 'text-error']}>
				{formato.format(regla.stock)}
			</span>
			<span class="secundario">{regla.unidad}</span>
		</td>
		<td class="numero text-suave">
			{formato.format(regla.minimo)} / {formato.format(regla.maximo)}
		</td>
		<td class="numero text-suave">{regla.en_camino ? formato.format(regla.en_camino) : '-'}</td>
		<td>
			{#if puedeComprar}
				<input
					class="input w-24 text-right input-sm"
					inputmode="decimal"
					aria-label="Cantidad a pedir de {regla.nombre}"
					value={textoCantidad(regla)}
					oninput={(evento) => (cantidades[regla.id] = evento.currentTarget.value)}
				/>
			{:else}
				<span class="tabular-nums">{formato.format(regla.sugerido)}</span>
			{/if}
			{#if insumo.presentacion && cantidadDe(regla) > 0}
				<p class="secundario whitespace-nowrap">
					{textoPresentacion(bultosPara(cantidadDe(regla), insumo.factor), insumo.presentacion)}
				</p>
			{/if}
		</td>
		<td>
			{#if insumo.proveedor_id}
				{insumo.proveedor}
			{:else}
				<a class="link text-suave" href={resolve(`insumos/${insumo.id}`)}>
					Falta proveedor habitual
				</a>
			{/if}
		</td>
	{/snippet}
</Listado>
