<script lang="ts">
	import { dev } from '$app/env';
	import { resolve } from '$app/paths';
	import { EstadoBadge, Icono, Modal, PageLayout, Seccion } from '#lib/ui/index.ts';
	import { intentar } from '#lib/ui/acciones.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import FormEntrega from '#lib/modulos/entregas/componentes/FormEntrega.svelte';
	import { Reparto } from '#lib/modulos/entregas/reparto/reparto.svelte.ts';
	import type {
		CargaEntrega,
		EntregaPendiente,
		OrdenReparto
	} from '#lib/modulos/entregas/reparto/tipos.ts';
	import { ESTADO_ENTREGA } from '#lib/modulos/entregas/tipos.ts';
	import { palabrasBusqueda } from '#lib/utils/busqueda.ts';
	import { estiloDeMarca } from '#lib/utils/color-marca.ts';
	import { formatearFecha, formatearFechaHora } from '#lib/utils/fechas.ts';

	const MINIMO_PARA_BUSCAR = 6;
	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
	const reparto = new Reparto();

	let busqueda = $state('');
	let elegida = $state.raw<OrdenReparto | null>(null);
	let abierto = $state(false);
	let completa = $state(false);
	let guardando = $state(false);

	const visibles = $derived.by(() => {
		const palabras = palabrasBusqueda(busqueda).map((palabra) => palabra.toLowerCase());
		return reparto.ordenes.filter((orden) => {
			const texto =
				`${orden.codigo} ${orden.lugar} ${orden.cliente} ${orden.direccion}`.toLowerCase();
			return palabras.every((palabra) => texto.includes(palabra));
		});
	});

	$effect(() => {
		if (!dev) {
			navigator.serviceWorker
				?.register('/service-worker.js', { scope: '/reparto', type: 'module' })
				.catch((causa) => console.warn('[reparto] Sin modo sin señal', causa));
		}
		return reparto.iniciar();
	});

	function abrir(orden: OrdenReparto) {
		elegida = orden;
		abierto = true;
	}

	async function entregar(carga: CargaEntrega) {
		const orden = elegida;
		if (!orden || guardando) return;
		await intentar(
			{
				exito: 'Entrega guardada',
				error: 'No se pudo guardar la entrega en este equipo',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				await reparto.entregar(orden, carga);
				abierto = false;
			}
		);
	}

	async function actualizar() {
		const resultado = await reparto.sincronizar();
		if (resultado?.espera === 'conexion') toast.info('Seguís sin conexión');
		else if (resultado && !resultado.espera) toast.success('Al día');
	}

	const descartar = (entrega: EntregaPendiente) =>
		confirmarYEjecutar({
			titulo: `Descartar la entrega de ${entrega.codigo}`,
			mensaje: 'Se borran de este equipo la firma, las fotos y las cantidades cargadas.',
			accion: 'Descartar',
			exito: 'Entrega descartada',
			ejecutar: () => reparto.descartar(entrega)
		});
</script>

<svelte:head>
	<title>Reparto</title>
	{#if reparto.datos}
		<svelte:element this={'style'}>{estiloDeMarca(reparto.datos.empresa.color)}</svelte:element>
	{/if}
</svelte:head>

<header
	class="sticky top-0 z-40 flex h-16 items-center gap-grupo border-b border-base-300 bg-base-100 px-pagina"
>
	<a
		class="btn btn-square btn-ghost"
		href={resolve('entregas')}
		data-sveltekit-reload
		aria-label="Volver al sistema"
	>
		<Icono nombre="izquierda" class="size-5" />
	</a>
	<div class="min-w-0 flex-1">
		<h1 class="font-semibold">Reparto</h1>
		{#if reparto.datos}
			<p class="secundario truncate">
				{reparto.datos.usuario.nombre} · {reparto.datos.empresa.razon_social}
			</p>
		{/if}
	</div>
	{#if reparto.espera === 'conexion'}
		<span class="badge badge-soft badge-warning">Sin señal</span>
	{/if}
	<button class="btn btn-sm" disabled={reparto.sincronizando} onclick={actualizar}>
		{#if reparto.sincronizando}
			<span class="loading loading-xs loading-spinner"></span>
		{/if}
		Actualizar
	</button>
</header>

<PageLayout>
	{#if reparto.espera === 'sesion'}
		<div role="alert" class="alert alert-soft alert-warning">
			<Icono nombre="alerta" />
			<span class="text-base-content">
				Ingresá al sistema para actualizar{reparto.pendientes.length
					? ' y mandar las entregas guardadas'
					: ''}.
			</span>
			<a class="btn btn-sm" href={resolve('login')} data-sveltekit-reload>Ingresar</a>
		</div>
	{:else if reparto.espera === 'permiso'}
		<div role="alert" class="alert alert-soft alert-error">
			<span class="text-base-content">Tu usuario no tiene permiso para entregar.</span>
		</div>
	{/if}

	{#if reparto.pendientes.length}
		<Seccion
			titulo="Sin enviar"
			descripcion="Están guardadas en este equipo y se mandan solas cuando vuelve la señal."
		>
			<ul class="divide-y divide-base-300">
				{#each reparto.pendientes as entrega (entrega.clave)}
					{@const ajena = reparto.datos && entrega.usuario_id !== reparto.datos.usuario.id}
					<li class="flex flex-wrap items-center gap-grupo py-celda">
						<div class="min-w-48 flex-1">
							<p><span class="font-mono">{entrega.codigo}</span> · {entrega.lugar}</p>
							<p class="secundario">
								Recibió {entrega.recibio} · {formatearFechaHora(entrega.entregada_at)}
							</p>
							{#if entrega.rechazo}
								<p class="mt-1 text-sm text-error">No se registró: {entrega.rechazo}</p>
							{:else if ajena}
								<p class="mt-1 text-sm text-warning">
									La cargó otro usuario: se manda cuando vuelva a ingresar.
								</p>
							{/if}
						</div>
						{#if entrega.rechazo && !ajena}
							<button class="btn btn-ghost btn-sm" onclick={() => descartar(entrega)}>
								Descartar
							</button>
							<button class="btn btn-sm" onclick={() => reparto.reintentar(entrega)}>
								Reintentar
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</Seccion>
	{/if}

	{#if reparto.ordenes.length > MINIMO_PARA_BUSCAR}
		<input
			type="search"
			class="input w-full"
			aria-label="Buscar"
			placeholder="Buscar por lugar, cliente, dirección o número..."
			bind:value={busqueda}
		/>
	{/if}

	<ul class="grid gap-pagina md:grid-cols-2">
		{#each visibles as orden (orden.id)}
			<li class="flex flex-col gap-grupo seccion">
				<div class="flex items-start justify-between gap-grupo">
					<div class="min-w-0">
						<h2 class="font-semibold">{orden.lugar}</h2>
						<p class="secundario">
							{orden.cliente} · <span class="font-mono">{orden.codigo}</span>
						</p>
					</div>
					<EstadoBadge class="badge-sm" estado={ESTADO_ENTREGA[orden.estado]} />
				</div>
				{#if orden.direccion || orden.mapa}
					<p class="text-sm">
						{orden.direccion}
						{#if orden.mapa}
							<a
								class="link link-primary"
								href={orden.mapa}
								target="_blank"
								rel="external noopener noreferrer"
							>
								Ver en el mapa
							</a>
						{/if}
					</p>
				{/if}
				{#if orden.fecha_entrega}
					<p class="text-sm text-suave">Para el {formatearFecha(orden.fecha_entrega)}</p>
				{/if}
				{#each [orden.notas, orden.observaciones].filter(Boolean) as nota, i (i)}
					<div role="note" class="alert alert-soft alert-warning">
						<Icono nombre="mensaje" />
						<p class="text-sm whitespace-pre-line text-base-content">{nota}</p>
					</div>
				{/each}
				<ul class="text-sm">
					{#each orden.lineas.filter((linea) => linea.preparada > 0) as linea (linea.id)}
						<li class="flex justify-between gap-grupo py-1">
							<span>{linea.nombre}</span>
							<span class="whitespace-nowrap text-suave tabular-nums">
								{formato.format(linea.preparada)}
								{linea.unidad}
							</span>
						</li>
					{/each}
				</ul>
				<button class="btn mt-auto btn-primary" onclick={() => abrir(orden)}>Entregar</button>
			</li>
		{/each}
	</ul>

	{#if !visibles.length}
		<p class="py-10 text-center text-suave">
			{#if !reparto.listo || (reparto.sincronizando && !reparto.datos)}
				Cargando...
			{:else if !reparto.datos}
				Abrí esta pantalla con señal para traer las órdenes.
			{:else if busqueda}
				Ninguna orden coincide con la búsqueda.
			{:else}
				No hay órdenes para entregar.
			{/if}
		</p>
	{/if}

	{#if reparto.datos}
		<p class="secundario text-center">
			Actualizado {formatearFechaHora(new Date(reparto.datos.actualizado))}
		</p>
	{/if}
</PageLayout>

{#if elegida}
	<Modal
		bind:open={abierto}
		titulo={elegida.lugar}
		descripcion={`${elegida.codigo} · Lo que no se entregue vuelve al stock del depósito.`}
		ancho="lg"
		accion={{
			etiqueta: 'Entregar',
			form: 'entregar-reparto',
			pendiente: guardando,
			deshabilitada: !completa
		}}
	>
		<FormEntrega
			id="entregar-reparto"
			lineas={elegida.lineas}
			exigeConstancia
			bind:completa
			alEntregar={entregar}
		/>
	</Modal>
{/if}
