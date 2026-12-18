<script lang="ts">
	import { onMount, type Component, type Snippet } from 'svelte';
	import { slide } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import { page } from '$app/state';
	import { SideBarToggle } from '#lib/ui/icons/index.ts';

	type Tab = {
		href: string;
		label: string;
		icon?: Component;
		subtabs?: { href: string; label: string }[];
	};

	let { tabs, children }: { tabs: Tab[]; children: Snippet } = $props();

	let abierto = $state(true);
	const esMobile = () => !matchMedia('(min-width: 1024px)').matches;
	onMount(() => {
		if (esMobile()) abierto = false;
	});
	let expandida = $state<string | null>(null);
	const navegar = (evento: MouseEvent, tab: Tab) => {
		if (tab.subtabs?.length && esMobile()) {
			evento.preventDefault();
			expandida = expandida === tab.href ? null : tab.href;
			return;
		}
		if (esMobile()) abierto = false;
		else if (tab.subtabs?.length) abierto = true;
	};

	let flotante = $state<{ tab: Tab; top: number; left: number } | null>(null);
	let cierre: ReturnType<typeof setTimeout> | undefined;
	const puedeFlotar = () => matchMedia('(hover: hover) and (min-width: 1024px)').matches;

	let puntero = { x: 0, y: 0 };
	let ancla: { x: number; y: number } | null = null;
	let menuFlotante: HTMLElement | undefined;

	const seguirPuntero = (evento: PointerEvent) => {
		puntero = { x: evento.clientX, y: evento.clientY };
	};

	function enCamino() {
		if (!ancla || !menuFlotante) return false;
		const { left, top, bottom } = menuFlotante.getBoundingClientRect();
		const vertices = [ancla, { x: left, y: top - 12 }, { x: left, y: bottom + 12 }];
		const lados = vertices.map((a, i) => {
			const b = vertices[(i + 1) % 3];
			return (puntero.x - b.x) * (a.y - b.y) - (a.x - b.x) * (puntero.y - b.y);
		});
		return lados.every((lado) => lado >= 0) || lados.every((lado) => lado <= 0);
	}

	function cuandoLlegue(accion: () => void, limite = Date.now() + 600) {
		clearTimeout(cierre);
		cierre = setTimeout(() => {
			if (enCamino() && Date.now() < limite) cuandoLlegue(accion, limite);
			else accion();
		}, 100);
	}

	function abrirFlotante(fila: HTMLElement, tab: Tab) {
		if (!tab.subtabs?.length || !puedeFlotar() || (abierto && tabActivo(tab))) {
			flotante = null;
			return;
		}
		const borde = fila.closest('aside')?.getBoundingClientRect().right ?? 0;
		flotante = { tab, top: fila.getBoundingClientRect().top, left: borde };
	}

	function mostrarFlotante(evento: MouseEvent, tab: Tab) {
		const fila = evento.currentTarget as HTMLElement;
		if (flotante && flotante.tab !== tab && enCamino()) {
			cuandoLlegue(() => abrirFlotante(fila, tab));
			return;
		}
		clearTimeout(cierre);
		abrirFlotante(fila, tab);
	}

	function salirDeFila() {
		ancla = { ...puntero };
		cuandoLlegue(() => (flotante = null));
	}

	function ocultarFlotante() {
		ancla = null;
		clearTimeout(cierre);
		cierre = setTimeout(() => (flotante = null), 150);
	}

	const mantenerFlotante = () => clearTimeout(cierre);

	function ubicar(menu: HTMLElement) {
		menuFlotante = menu;
		menu.showPopover();
		const { top, height } = menu.getBoundingClientRect();
		const maximo = innerHeight - height - 8;
		if (top > maximo) menu.style.top = `${Math.max(8, maximo)}px`;
		return () => {
			if (menuFlotante === menu) menuFlotante = undefined;
		};
	}

	function puntaje(href: string) {
		const destino = new URL(href, page.url.origin);
		const ruta = page.url.pathname;
		const coincide =
			destino.pathname === '/'
				? ruta === '/'
				: ruta === destino.pathname || ruta.startsWith(`${destino.pathname}/`);
		if (!coincide) return 0;
		for (const [clave, valor] of destino.searchParams) {
			if (page.url.searchParams.get(clave) !== valor) return 0;
		}
		return destino.pathname.length * 10 + [...destino.searchParams].length + 1;
	}

	const enlaceActivo = $derived.by(() => {
		let mejor = { href: '', puntaje: 0 };
		for (const tab of tabs) {
			for (const enlace of tab.subtabs?.length ? tab.subtabs : [tab]) {
				const valor = puntaje(enlace.href);
				if (valor > mejor.puntaje) mejor = { href: enlace.href, puntaje: valor };
			}
		}
		return mejor.href;
	});

	const activo = (href: string) => href === enlaceActivo;
	const tabActivo = (tab: Tab) =>
		tab.subtabs?.length ? tab.subtabs.some((s) => activo(s.href)) : activo(tab.href);
</script>

<svelte:window onpointermove={seguirPuntero} />

<div class="drawer grow lg:drawer-open">
	<input id="menu-lateral" type="checkbox" class="drawer-toggle" bind:checked={abierto} />

	<div class="drawer-content min-w-0">
		<label
			for="menu-lateral"
			aria-label="Abrir menú"
			class="btn m-2 btn-square btn-ghost lg:hidden print:hidden"
		>
			<SideBarToggle />
		</label>
		{@render children()}
	</div>

	<div
		class="drawer-side top-16 z-30 h-[calc(100dvh-4rem)] print:hidden is-drawer-close:overflow-visible"
	>
		<label for="menu-lateral" aria-label="Cerrar menú" class="drawer-overlay"></label>
		<aside
			class="flex min-h-full flex-col border-r border-base-300 bg-base-100 is-drawer-close:w-16 is-drawer-open:w-52"
		>
			<label
				for="menu-lateral"
				aria-label="Contraer menú"
				class={[
					'btn m-2 btn-square self-end btn-ghost transition-transform btn-sm max-lg:hidden',
					abierto && 'rotate-180'
				]}
			>
				<SideBarToggle />
			</label>
			<ul class="menu w-full grow gap-1 max-lg:pt-3">
				{#each tabs as tab (tab.href)}
					<li onmouseenter={(evento) => mostrarFlotante(evento, tab)} onmouseleave={salirDeFila}>
						<a
							href={resolve(tab.href.slice(1) as Path as '')}
							class={[
								tabActivo(tab) &&
									(tab.subtabs?.length && abierto ? 'seccion-activa' : 'menu-active'),
								!tab.subtabs?.length && 'is-drawer-close:tooltip is-drawer-close:tooltip-right'
							]}
							data-tip={tab.label}
							onclick={(evento) => navegar(evento, tab)}
						>
							{#if tab.icon}<tab.icon />{/if}
							<span class="is-drawer-close:hidden">{tab.label}</span>
						</a>
						{#if tab.subtabs && abierto && (tabActivo(tab) || expandida === tab.href)}
							<ul class="submenu is-drawer-close:hidden" transition:slide={{ duration: 160 }}>
								{#each tab.subtabs as subtab (subtab.href)}
									<li>
										<a
											href={resolve(subtab.href.slice(1) as Path as '')}
											class={[activo(subtab.href) && 'menu-active']}
											onclick={(evento) => navegar(evento, subtab)}
										>
											{subtab.label}
										</a>
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		</aside>
	</div>
</div>

{#if flotante}
	{#key flotante.tab.href}
		<ul
			popover="manual"
			class="menu fixed inset-auto z-50 m-0 w-56 rounded-box border border-base-300 bg-base-100 p-2 shadow-lg"
			style:top="{flotante.top}px"
			style:left="{flotante.left}px"
			onmouseenter={mantenerFlotante}
			onmouseleave={ocultarFlotante}
			{@attach ubicar}
		>
			<li class="menu-title">{flotante.tab.label}</li>
			{#each flotante.tab.subtabs ?? [] as subtab (subtab.href)}
				<li>
					<a
						href={resolve(subtab.href.slice(1) as Path as '')}
						class={[activo(subtab.href) && 'menu-active']}
						onclick={() => (flotante = null)}
					>
						{subtab.label}
					</a>
				</li>
			{/each}
		</ul>
	{/key}
{/if}
