<script lang="ts">
	import { resolve } from '$app/paths';
	import { EncabezadoPagina, PageLayout, Seccion } from '#lib/ui/index.ts';
	import { confirmarYEjecutar } from '#lib/ui/confirmar.svelte.ts';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import CargarCertificado from '#lib/modulos/finanzas/componentes/CargarCertificado.svelte';
	import ConfigFacturacionDialog from '#lib/modulos/finanzas/componentes/ConfigFacturacionDialog.svelte';
	import {
		generarPedidoCertificado,
		getConexionArca,
		probarConexionArca
	} from '#lib/modulos/finanzas/arca.remote.ts';
	import { getConfigFacturacion } from '#lib/modulos/finanzas/facturas.remote.ts';
	import { mensajeServidor } from '#lib/utils/errores.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';

	const ESTADO = {
		lista: { nombre: 'Certificado cargado', clase: 'badge-success' },
		falta: { nombre: 'Sin conectar', clase: 'badge-warning' },
		ilegible: { nombre: 'Hay que volver a cargarlo', clase: 'badge-error' },
		cuit: { nombre: 'Es de otro CUIT', clase: 'badge-error' },
		vencida: { nombre: 'Vencido', clase: 'badge-error' }
	};

	const [conexion, config] = $derived(
		await Promise.all([getConexionArca(), getConfigFacturacion()])
	);
	const estado = $derived(ESTADO[conexion.estado]);
	const generando = new Envio();
	const probando = new Envio();
	let prueba = $state<Awaited<ReturnType<typeof probarConexionArca>>>();
	let dialogo = $state<ConfigFacturacionDialog>();
	let renovando = $state(false);
	const faltantes = $derived(
		config.puntos.map(({ numero }) => numero).filter((n) => !prueba?.puntos?.includes(n))
	);
	const faltaAutorizar = $derived(!!prueba && !(prueba.ok && prueba.puntos?.length));
	const conPasos = $derived(
		renovando || conexion.estado !== 'lista' || !!conexion.solicitud || faltaAutorizar
	);

	async function certificadoCargado() {
		renovando = false;
		await probar();
	}

	async function probar() {
		prueba = undefined;
		await probando.intentar(
			{ error: (causa) => mensajeServidor(causa, 'No se pudo probar la conexión') },
			async () => (prueba = await probarConexionArca())
		);
	}

	const generar = () =>
		generando.intentar(
			{
				exito: 'Pedido generado',
				error: (causa) => mensajeServidor(causa, 'No se pudo generar el pedido')
			},
			() => generarPedidoCertificado()
		);

	const generarOtro = () =>
		confirmarYEjecutar({
			mensaje:
				'¿Generar otro pedido? El anterior deja de servir: si ya lo subiste a ARCA, cargá ese certificado en lugar de generar uno nuevo.',
			ejecutar: () => generarPedidoCertificado(),
			exito: 'Pedido generado'
		});
</script>

<PageLayout>
	<EncabezadoPagina
		titulo="Conexión con ARCA"
		descripcion="El certificado con el que tu empresa pide el CAE de cada factura."
		volver={{ href: '/finanzas/facturas', etiqueta: 'Facturas' }}
	/>

	<Seccion titulo="Estado">
		{#snippet acciones()}
			<span class="badge badge-soft {estado.clase}">{estado.nombre}</span>
		{/snippet}
		<dl class="datos">
			<div>
				<dt>CUIT</dt>
				<dd class="font-mono">{conexion.cuit ?? '—'}</dd>
			</div>
			<div>
				<dt>Punto de venta</dt>
				<dd class="font-mono">{config.puntos.map(({ numero }) => numero).join(', ') || '—'}</dd>
			</div>
			<div>
				<dt>Vence</dt>
				<dd>{conexion.vence ? formatearFecha(conexion.vence) : '—'}</dd>
			</div>
			{#if conexion.alias}
				<div>
					<dt>Nombre en ARCA</dt>
					<dd>{conexion.alias}</dd>
				</div>
			{/if}
			{#if conexion.cargado_at}
				<div>
					<dt>Cargado</dt>
					<dd>
						{formatearFecha(conexion.cargado_at)}
						{#if conexion.cargado_por}<span class="text-suave">
								por {conexion.cargado_por}
							</span>{/if}
					</dd>
				</div>
			{/if}
		</dl>
		{#if conexion.del_servidor}
			<p class="text-sm text-suave">Usa el certificado instalado en el servidor.</p>
		{/if}
		{#if !conexion.cuit}
			<div role="alert" class="alert alert-soft alert-warning">
				<span>Falta un CUIT válido en los datos de la empresa.</span>
				<a class="btn btn-sm" href={resolve('configuracion/empresa')}>Cargar CUIT</a>
			</div>
		{/if}
		{#if conexion.estado === 'lista'}
			<div class="flex flex-wrap gap-grupo">
				<button class="btn btn-sm" disabled={probando.activo} onclick={probar}>
					{#if probando.activo}<span class="loading loading-xs loading-spinner"></span>{/if}
					Probar conexión
				</button>
				<button class="btn btn-ghost btn-sm" onclick={() => dialogo?.abrir(config)}>
					Datos fiscales
				</button>
				{#if conexion.puede_guardar && !conPasos}
					<button class="btn btn-ghost btn-sm" onclick={() => (renovando = true)}>
						Renovar certificado
					</button>
				{/if}
			</div>
		{/if}
		{#if prueba && !prueba.ok}
			<div role="alert" class="alert alert-soft alert-warning"><span>{prueba.mensaje}</span></div>
		{:else if prueba?.puntos?.length}
			<div role="status" class="alert alert-soft alert-success">
				<span>
					Conectado. Puntos de venta habilitados: {prueba.puntos.join(', ')}.
					{#if !config.puntos.length}Elegí el tuyo en Datos fiscales.
					{:else if faltantes.length}No está entre ellos el {faltantes.join(', ')}: revisalo en
						{config.por_sede ? 'Configuración › Sedes' : 'Datos fiscales'}.
					{/if}
				</span>
			</div>
		{:else if prueba}
			<div role="status" class="alert alert-soft alert-warning">
				<span>
					Conectado, pero ARCA no informa ningún punto de venta para web services. Dalo de alta en
					ARCA y volvé a probar.
				</span>
			</div>
		{/if}
	</Seccion>

	{#if !conexion.puede_guardar}
		<div role="alert" class="alert alert-soft">
			<span>
				En este servidor no se pueden cargar certificados. Staging nunca se conecta con ARCA: hacelo
				en producción.
			</span>
		</div>
	{:else if conexion.cuit && conPasos}
		<div class="grid gap-pagina lg:grid-cols-2">
			<Seccion
				titulo="1. Generar el pedido"
				descripcion="La clave privada se crea y queda cifrada en el sistema: no hace falta guardarla ni enviarla."
			>
				{#if conexion.solicitud}
					<div class="flex flex-wrap items-center gap-grupo">
						<a
							class="btn btn-sm"
							download="pedido-arca.csr"
							href="data:application/pkcs10;charset=utf-8,{encodeURIComponent(
								conexion.solicitud.csr
							)}"
						>
							Descargar pedido (.csr)
						</a>
						<button class="btn btn-ghost btn-sm" onclick={generarOtro}>Generar otro</button>
						<span class="secundario">Generado el {formatearFecha(conexion.solicitud.creada)}</span>
					</div>
				{:else}
					<button
						class={['btn self-start btn-sm', conexion.estado !== 'lista' && 'btn-primary']}
						disabled={generando.activo}
						onclick={generar}
					>
						{#if generando.activo}<span class="loading loading-xs loading-spinner"></span>{/if}
						Generar pedido
					</button>
				{/if}
			</Seccion>

			<Seccion
				titulo="2. Pedir el certificado en ARCA"
				descripcion="Con la clave fiscal de quien administra las relaciones, actuando por la empresa."
			>
				<ol class="list-decimal space-y-1 pl-5 text-sm">
					<li>
						Entrá a <strong>Administración de Certificados Digitales</strong>. Si no aparece,
						habilitalo en Administrador de Relaciones › ARCA › Servicios interactivos.
					</li>
					<li>
						Elegí la empresa, tocá <strong>Agregar alias</strong>, ponele un nombre sin espacios y
						subí el pedido.
					</li>
					<li>En <strong>Ver</strong>, descargá el certificado (.crt).</li>
				</ol>
			</Seccion>

			<Seccion
				titulo="3. Autorizarlo para facturar"
				descripcion="Sin este paso ARCA rechaza la conexión."
			>
				<ol class="list-decimal space-y-1 pl-5 text-sm">
					<li>
						En <strong>Administrador de Relaciones</strong>, elegí la empresa y tocá
						<strong>Nueva Relación</strong>.
					</li>
					<li>
						Buscá ARCA (o AFIP) › WebServices › <strong>Facturación Electrónica</strong>.
					</li>
					<li>Como representante, elegí el alias del paso 2 (computador fiscal).</li>
					<li>
						En <strong>Administración de puntos de venta y domicilios</strong>, dá de alta uno del
						tipo web services.
					</li>
				</ol>
			</Seccion>

			<Seccion titulo="4. Cargar el certificado">
				<CargarCertificado conPedido={!!conexion.solicitud} alCargar={certificadoCargado} />
			</Seccion>
		</div>
	{/if}
</PageLayout>

<ConfigFacturacionDialog bind:this={dialogo} />
