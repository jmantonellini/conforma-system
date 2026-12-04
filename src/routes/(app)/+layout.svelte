<script lang="ts">
	import type { LayoutProps } from './$types';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { recordarListado, registrarNavegacion } from '$lib/ui/volver';
	import Header from '$lib/ui/Header.svelte';
	import { SideBar } from '$lib/ui';
	import {
		Fabricacion,
		Document,
		Finanzas,
		Graph,
		Price,
		Producto,
		Puzzle,
		Rocket,
		Settings,
		Stock,
		Truck,
		Users
	} from '$lib/ui/icons';
	import Pedido from '$lib/ui/icons/Pedido.svelte';
	import { Modulos, Paths } from '$lib/tipos';
	import { can } from '$lib/utils/permissions';

	let { children, data }: LayoutProps = $props();

	afterNavigate(registrarNavegacion);
	$effect(() => recordarListado(page.url));

	const tabs = $derived([
		{ href: Paths.INICIO, label: 'Inicio', icon: Graph },
		{ href: Paths.TAREAS, label: 'Tareas', icon: Rocket },
		...(can(data.user, data.permisos, Modulos.COTIZACIONES)
			? [{ href: Paths.COTIZACIONES, label: 'Cotizaciones', icon: Price }]
			: []),
		...(can(data.user, data.permisos, Modulos.PEDIDOS)
			? [{ href: Paths.PEDIDOS, label: 'Pedidos', icon: Pedido }]
			: []),
		...(can(data.user, data.permisos, Modulos.FABRICACION)
			? [{ href: Paths.FABRICACION, label: 'Fabricación', icon: Fabricacion }]
			: []),
		...(can(data.user, data.permisos, 'contactos')
			? [{ href: Paths.CONTACTOS, label: 'Contactos', icon: Users }]
			: []),
		...(can(data.user, data.permisos, Modulos.PRODUCTOS)
			? [{ href: Paths.PRODUCTOS, label: 'Productos', icon: Producto }]
			: []),
		...(can(data.user, data.permisos, Modulos.INSUMOS)
			? [{ href: Paths.INSUMOS, label: 'Insumos', icon: Puzzle }]
			: []),
		...(can(data.user, data.permisos, Modulos.STOCK)
			? [{ href: Paths.STOCK, label: 'Stock', icon: Stock }]
			: []),
		...(can(data.user, data.permisos, Modulos.ENVIOS)
			? [{ href: Paths.ENVIOS, label: 'Envíos', icon: Truck }]
			: []),
		...(can(data.user, data.permisos, Modulos.FINANZAS)
			? [
					{
						href: Paths.FINANZAS,
						label: 'Finanzas',
						icon: Finanzas,
						subtabs: [
							{ href: Paths.FINANZAS_FACTURAS, label: 'Facturas' },
							{ href: Paths.FINANZAS_COBRANZAS, label: 'Cobranzas' },
							{ href: Paths.FINANZAS_CLIENTES, label: 'Saldos de clientes' },
							{ href: Paths.FINANZAS_COMPRAS, label: 'Compras' },
							{ href: Paths.FINANZAS_PAGOS, label: 'Pagos' },
							{ href: Paths.FINANZAS_PROVEEDORES, label: 'Saldos de proveedores' },
							{ href: Paths.FINANZAS_CHEQUES, label: 'Cheques' },
							{ href: Paths.FINANZAS_IMPUESTOS, label: 'Impuestos' }
						]
					}
				]
			: []),
		...(can(data.user, data.permisos, Modulos.REPORTES)
			? [{ href: Paths.REPORTES, label: 'Reportes', icon: Document }]
			: []),
		...(can(data.user, data.permisos, Modulos.CONFIGURACION)
			? [
					{
						href: Paths.CONFIGURACION_ESTADOS,
						label: 'Configuración',
						icon: Settings,
						subtabs: [
							{ href: Paths.CONFIGURACION_EMPRESA, label: 'Datos de la empresa' },
							{ href: Paths.CONFIGURACION_USUARIOS, label: 'Usuarios' },
							{ href: Paths.CONFIGURACION_EMPLEADOS, label: 'Empleados' },
							{ href: Paths.CONFIGURACION_ROLES, label: 'Roles' },
							{ href: Paths.CONFIGURACION_ESTADOS, label: 'Catálogos y estados' }
						]
					}
				]
			: [])
	]);
</script>

<div class="flex min-h-screen flex-col bg-base-200 print:bg-base-100">
	<div class="contents print:hidden">
		<Header usuario={data.user} permisos={data.permisos} empresa={data.empresa} />
	</div>
	<SideBar {tabs}>
		{@render children()}
	</SideBar>
</div>
