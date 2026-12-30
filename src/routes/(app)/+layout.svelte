<script lang="ts">
	import type { LayoutProps } from './$types';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { recordarListado, registrarNavegacion } from '#lib/ui/volver.ts';
	import Header from '#lib/ui/Header.svelte';
	import { SideBar } from '#lib/ui/index.ts';
	import type { Component } from 'svelte';
	import {
		Carrito,
		Fabricacion,
		Document,
		Finanzas,
		Graph,
		Identificacion,
		Price,
		Puzzle,
		Rocket,
		Settings,
		Stock,
		Truck,
		Users
	} from '#lib/ui/icons/index.ts';
	import { usaAutopartes } from '#lib/modulos/productos/tipos.ts';
	import { seccionesHabilitadas } from '#lib/modulos/reportes/tipos.ts';
	import { Modulos, Paths } from '#lib/tipos.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { diasHasta, formatearFecha } from '#lib/utils/fechas.ts';
	import { estiloDeMarca } from '#lib/utils/color-marca.ts';

	let { children, data }: LayoutProps = $props();

	afterNavigate(registrarNavegacion);
	$effect(() => recordarListado(page.url));

	const puede = (modulo: string) => can(data.user, data.permisos, modulo);
	const visibles = (subtabs: { href: string; label: string; modulo: string }[]) =>
		subtabs.filter((subtab) => puede(subtab.modulo));
	const area = (
		label: string,
		icon: Component,
		subtabs: { href: string; label: string; modulo: string }[]
	) => {
		const permitidos = visibles(subtabs);
		return permitidos.length
			? [{ href: permitidos[0].href, label, icon, subtabs: permitidos }]
			: [];
	};

	const sinSede = $derived(data.user?.limite_sede === 0);
	const aviso = $derived.by(() => {
		const acceso = data.acceso;
		if (acceso.tipo === 'gracia') {
			return {
				clase: 'alert-warning',
				texto: `La suscripción venció el ${formatearFecha(acceso.hasta)}. El sistema se bloquea el ${formatearFecha(acceso.bloqueaEl)}.`
			};
		}
		if (
			acceso.tipo === 'vigente' &&
			data.user?.suscripcion?.estado !== 'activa' &&
			diasHasta(acceso.hasta) <= 3
		) {
			return {
				clase: 'alert-info',
				texto: `Tu acceso vence el ${formatearFecha(acceso.hasta)}. Suscribite para no perderlo.`
			};
		}
		return null;
	});

	const tabs = $derived([
		{ href: Paths.INICIO, label: 'Inicio', icon: Graph },
		{ href: Paths.TAREAS, label: 'Tareas', icon: Rocket },
		...area('Ventas', Price, [
			{ href: Paths.COTIZACIONES, label: 'Cotizaciones', modulo: Modulos.COTIZACIONES },
			{ href: Paths.PEDIDOS, label: 'Pedidos', modulo: Modulos.PEDIDOS },
			{ href: `${Paths.CONTACTOS}?rol=cliente`, label: 'Clientes', modulo: Modulos.CONTACTOS },
			{
				href: Paths.INSUMOS_PLANTILLAS,
				label: 'Plantillas de insumos',
				modulo: Modulos.COTIZACIONES
			}
		]),
		...area('Producción', Fabricacion, [
			{
				href: Paths.FABRICACION,
				label: 'Órdenes de fabricación',
				modulo: Modulos.FABRICACION
			},
			{
				href: Paths.FABRICACION_ESCAPES,
				label: usaAutopartes(data.user?.modulos) ? 'Escapes fabricados' : 'Unidades fabricadas',
				modulo: Modulos.FABRICACION
			},
			{ href: Paths.PRODUCTOS, label: 'Productos', modulo: Modulos.PRODUCTOS }
		]),
		...area('Compras', Carrito, [
			{ href: Paths.COMPRAS, label: 'Órdenes de compra', modulo: Modulos.COMPRAS },
			{
				href: `${Paths.COMPRAS}?estado=enviada,parcial`,
				label: 'Por recibir',
				modulo: Modulos.COMPRAS
			},
			{
				href: `${Paths.CONTACTOS}?rol=proveedor`,
				label: 'Proveedores',
				modulo: Modulos.CONTACTOS
			}
		]),
		...area('Inventario', Stock, [
			{ href: Paths.INSUMOS, label: 'Insumos', modulo: Modulos.INSUMOS },
			{
				href: Paths.INSUMOS_MOVIMIENTOS,
				label: 'Ingresos y consumos',
				modulo: Modulos.INSUMOS
			},
			{ href: Paths.STOCK, label: 'Stock de productos', modulo: Modulos.STOCK },
			{ href: Paths.ENVIOS, label: 'Envíos', modulo: Modulos.ENVIOS }
		]),
		...area('Entregas', Truck, [
			{ href: Paths.ENTREGAS, label: 'Órdenes de entrega', modulo: Modulos.ENTREGAS },
			{ href: Paths.ENTREGAS_LUGARES, label: 'Lugares', modulo: Modulos.ENTREGAS }
		]),
		...area('Personal', Identificacion, [
			{ href: Paths.PERSONAL, label: 'Empleados', modulo: Modulos.PERSONAL },
			{
				href: Paths.PERSONAL_ESTRUCTURA,
				label: 'Organización',
				modulo: Modulos.PERSONAL
			}
		]),
		...(puede(Modulos.CONTACTOS)
			? [{ href: Paths.CONTACTOS, label: 'Contactos', icon: Users }]
			: []),
		...(puede(Modulos.FINANZAS)
			? [
					{
						href: Paths.FINANZAS,
						label: 'Finanzas',
						icon: Finanzas,
						subtabs: [
							{ href: Paths.FINANZAS, label: 'Resumen' },
							{ href: Paths.FINANZAS_FACTURAS, label: 'Facturas' },
							{ href: Paths.FINANZAS_COBRANZAS, label: 'Cobranzas' },
							{ href: Paths.FINANZAS_CLIENTES, label: 'Saldos de clientes' },
							{ href: Paths.FINANZAS_COMPRAS, label: 'Compras' },
							{ href: Paths.FINANZAS_PAGOS, label: 'Pagos' },
							{ href: Paths.FINANZAS_PROVEEDORES, label: 'Saldos de proveedores' },
							{ href: Paths.FINANZAS_CHEQUES, label: 'Cheques' },
							{ href: Paths.FINANZAS_IMPUESTOS, label: 'Impuestos' },
							{ href: Paths.FINANZAS_CONTABILIDAD, label: 'Contabilidad' }
						]
					}
				]
			: puede(Modulos.FACTURAS)
				? [{ href: Paths.FINANZAS_FACTURAS, label: 'Facturas', icon: Finanzas }]
				: []),
		...area(
			'Reportes',
			Document,
			seccionesHabilitadas(page.data.user?.modulos, {
				importes: can(data.user, data.permisos, Modulos.REPORTES, 'importes'),
				personal: puede(Modulos.PERSONAL)
			}).map((seccion) => ({
				href:
					seccion.valor === 'ventas'
						? Paths.REPORTES
						: `${Paths.REPORTES}?seccion=${seccion.valor}`,
				label: seccion.etiqueta,
				modulo: Modulos.REPORTES
			}))
		),
		...(puede(Modulos.CONFIGURACION)
			? [
					{
						href: Paths.CONFIGURACION_EMPRESA,
						label: 'Configuración',
						icon: Settings,
						subtabs: [
							{ href: Paths.CONFIGURACION_EMPRESA, label: 'Datos de la empresa' },
							{ href: Paths.CONFIGURACION_USUARIOS, label: 'Usuarios' },
							{ href: Paths.CONFIGURACION_SEDES, label: 'Sedes' },
							...(puede(Modulos.INSUMOS)
								? [{ href: Paths.CONFIGURACION_DEPOSITOS, label: 'Depósitos' }]
								: []),
							{ href: Paths.CONFIGURACION_ROLES, label: 'Roles' },
							{
								href: Paths.CONFIGURACION_ESTADOS,
								label: 'Catálogos y estados'
							},
							...(data.user?.facturacion === 'suscripcion'
								? [{ href: Paths.SUSCRIPCION, label: 'Suscripción' }]
								: [])
						]
					}
				]
			: []),
		...(data.user?.es_plataforma
			? [{ href: Paths.PLATAFORMA, label: 'Plataforma', icon: Puzzle }]
			: [])
	]);
</script>

<svelte:head>
	<svelte:element this={'style'}>{estiloDeMarca(data.empresa?.color)}</svelte:element>
</svelte:head>

<div class="flex min-h-screen flex-col bg-base-200 print:bg-base-100">
	<div class="contents print:hidden">
		<Header usuario={data.user} permisos={data.permisos} empresa={data.empresa} />
	</div>
	<SideBar {tabs}>
		{#if sinSede}
			<div role="alert" class="m-3 mb-0 alert rounded-box alert-soft alert-warning print:hidden">
				<span>
					Tu usuario no tiene una sede asignada, por eso no ves datos. Pedile a un administrador que
					la cargue en tu ficha de empleado.
				</span>
			</div>
		{/if}
		{#if aviso && page.url.pathname !== Paths.SUSCRIPCION}
			<div role="alert" class="alert alert-soft {aviso.clase} m-3 mb-0 rounded-box print:hidden">
				<span>{aviso.texto}</span>
				<a class="btn btn-sm" href={resolve('suscripcion')}>Ver suscripción</a>
			</div>
		{/if}
		{@render children()}
	</SideBar>
</div>
