<script lang="ts" module>
	export type Transicion = {
		estado_destino_id: number;
		destino_nombre: string;
		destino_slug: string;
		destino_color: string | null;
	};
	export type Proceso = {
		cotizacion?: number | null;
		pedido?: number | null;
		fabricacion?: number | null;
	};
	type EstadoFlujo = {
		id: number;
		nombre: string;
		color: string | null;
		grupo: string;
		orden: number;
		es_final: boolean;
	};
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { can } from '#lib/utils/permissions.ts';
	import EstadoBadge from './EstadoBadge.svelte';
	import Icono from './Icono.svelte';
	import MenuDesplegable from './MenuDesplegable.svelte';
	import { claseStatus } from './colores';
	import { destinoVolver, esPaginaAnterior } from './volver';

	let {
		titulo,
		subtitulo,
		volver,
		estado,
		estados = [],
		transiciones = [],
		onTransicion,
		puedeTransicionar = () => true,
		proceso,
		actual,
		acciones,
		menu,
		insignias,
		eliminar,
		editando = false,
		destacarAvance = true,
		class: clase = ''
	}: {
		titulo: string | Snippet;
		subtitulo?: string | Snippet | null;
		volver: { href: string; etiqueta: string };
		estado?: { id?: number; nombre: string | null; color: string | null } | null;
		estados?: EstadoFlujo[];
		transiciones?: Transicion[];
		onTransicion?: (transicion: Transicion) => void;
		puedeTransicionar?: (slug: string) => boolean;
		proceso?: Proceso;
		actual?: keyof Proceso;
		acciones?: Snippet;
		menu?: Snippet;
		insignias?: Snippet;
		eliminar?: { modulo: string; mensaje: string; onConfirmar: () => Promise<unknown> };
		editando?: boolean;
		destacarAvance?: boolean;
		class?: string;
	} = $props();

	const PASOS = [
		{ clave: 'cotizacion', etiqueta: 'Cotización', base: '/cotizaciones' },
		{ clave: 'pedido', etiqueta: 'Pedido', base: '/pedidos' },
		{ clave: 'fabricacion', etiqueta: 'Fabricación', base: '/fabricacion' }
	] as const;
	const pasos = $derived(
		proceso && actual ? PASOS.filter((p) => p.clave === actual || proceso[p.clave]) : []
	);

	const etapas = $derived.by(() => {
		const exito = estados.find((e) => e.es_final && e.grupo !== 'excepcion');
		return estados.filter(
			(e) =>
				e.id === estado?.id ||
				(e.grupo !== 'excepcion' && e.grupo !== 'pausado' && (!e.es_final || e === exito))
		);
	});
	const ordenActual = $derived(estados.find((e) => e.id === estado?.id)?.orden ?? -1);

	const disponibles = $derived(transiciones.filter((t) => puedeTransicionar(t.destino_slug)));
	const esAvance = (t: Transicion) => {
		const destino = etapas.find((e) => e.id === t.estado_destino_id);
		return !estados.length || (!!destino && destino.orden > ordenActual);
	};
	const avances = $derived(disponibles.filter(esAvance));
	const otras = $derived(disponibles.filter((t) => !esAvance(t)));

	const puedeEliminar = $derived(
		!!eliminar && can(page.data.user, page.data.permisos, eliminar.modulo, 'delete')
	);

	function regresar(evento: MouseEvent) {
		if (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey) return;
		evento.preventDefault();
		const destino = destinoVolver(volver.href);
		if (esPaginaAnterior(destino)) history.back();
		else goto(resolve(destino.slice(1) as Path as ''));
	}

	const pedirEliminacion = () =>
		eliminar && confirmarYEjecutar({ mensaje: eliminar.mensaje, ejecutar: eliminar.onConfirmar });
</script>

<header class={['encabezado-fijo flex flex-col gap-3', clase]}>
	<div class="grid items-center gap-3 md:grid-cols-[1fr_auto_1fr]">
		<a
			class="inline-flex w-fit items-center gap-1 text-sm text-suave hover:text-base-content"
			href={resolve(volver.href.slice(1) as Path as '')}
			onclick={regresar}
		>
			<Icono nombre="izquierda" />
			{volver.etiqueta}
		</a>

		{#if pasos.length > 1}
			<nav class="tabs-box tabs justify-self-center tabs-sm" aria-label="Documentos relacionados">
				{#each pasos as paso (paso.clave)}
					{#if paso.clave === actual}
						<span class="tab-active tab" aria-current="page">{paso.etiqueta}</span>
					{:else}
						<a
							class="tab"
							href={resolve(`${paso.base.slice(1)}/${proceso?.[paso.clave]}` as Path as '')}
						>
							{paso.etiqueta}
						</a>
					{/if}
				{/each}
			</nav>
		{:else}
			<span></span>
		{/if}

		<div class="flex flex-wrap items-center gap-2 md:justify-self-end">
			{#if onTransicion && !editando}
				{#each avances as transicion, indice (transicion.estado_destino_id)}
					<button
						class={['btn btn-sm', destacarAvance && indice === 0 && 'btn-primary']}
						onclick={() => onTransicion(transicion)}
					>
						{transicion.destino_nombre}
						<Icono nombre="flecha" />
					</button>
				{/each}
			{/if}
			{@render acciones?.()}
			{#if !editando && (menu || otras.length || puedeEliminar)}
				<MenuDesplegable
					class="btn btn-square btn-sm [&:not(:has(+ul_li))]:hidden"
					titulo="Más acciones"
					alFinal
				>
					{#snippet etiqueta()}<Icono nombre="mas" class="size-5" />{/snippet}
					{#if otras.length}
						<li class="menu-title">Cambiar estado</li>
						{#each otras as transicion (transicion.estado_destino_id)}
							<li>
								<button onclick={() => onTransicion?.(transicion)}>
									<span class={['status', claseStatus(transicion.destino_color)]}></span>
									{transicion.destino_nombre}
								</button>
							</li>
						{/each}
					{/if}
					{@render menu?.()}
					{#if puedeEliminar}
						<li class="mt-1 border-t border-base-300 pt-1">
							<button class="text-error" onclick={pedirEliminacion}>
								<Icono nombre="papelera" /> Eliminar
							</button>
						</li>
					{/if}
				</MenuDesplegable>
			{/if}
		</div>
	</div>

	<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
		<div class="flex min-w-0 flex-col gap-0.5">
			<div class="flex flex-wrap items-center gap-3">
				<h1 class="titulo-pagina">
					{#if typeof titulo === 'string'}{titulo}{:else}{@render titulo()}{/if}
				</h1>
				<EstadoBadge {estado} class={etapas.length ? 'lg:hidden' : ''} />
				{@render insignias?.()}
			</div>
			{#if typeof subtitulo === 'string'}
				{#if subtitulo}<p class="truncate text-sm text-suave">{subtitulo}</p>{/if}
			{:else if subtitulo}
				<p class="text-sm text-suave">{@render subtitulo()}</p>
			{/if}
		</div>

		{#if etapas.length}
			<ol class="hidden items-center gap-1 text-xs lg:flex" aria-label="Etapas">
				{#each etapas as etapa, indice (etapa.id)}
					<li class="flex items-center gap-1">
						{#if indice > 0}<Icono nombre="derecha" class="size-3 text-fantasma" />{/if}
						<span
							class={[
								'rounded-full px-2.5 py-1 whitespace-nowrap',
								etapa.id === estado?.id
									? 'bg-primary font-medium text-primary-content'
									: etapa.orden < ordenActual
										? 'text-suave'
										: 'text-tenue'
							]}
							aria-current={etapa.id === estado?.id ? 'step' : undefined}
						>
							{etapa.nombre}
						</span>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</header>
