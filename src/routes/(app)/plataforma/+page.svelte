<script lang="ts">
	import { mensajeServidor } from '#lib/utils/errores.ts';
	import { alEnviar, intentar } from '#lib/ui/acciones.ts';
	import { FormErrors, FormFieldWrapper, Icono, Modal, PageLayout, Table } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput, fechaRelativa, formatearFecha } from '#lib/utils/fechas.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';
	import { accesoSuscripcion } from '#lib/modulos/suscripcion/reglas.ts';
	import { TODOS_LOS_MODULOS } from '#lib/modulos/configuracion/modulos.ts';
	import { CATALOGO_PERMISOS } from '#lib/modulos/configuracion/permisos.ts';
	import SelectorModulos from '#lib/modulos/plataforma/componentes/SelectorModulos.svelte';
	import {
		crearEmpresaPlataforma,
		getEmpresasPlataforma,
		getConfigPlataforma,
		guardarEmpresaPlataforma,
		type EmpresaPlataforma
	} from '#lib/modulos/plataforma/plataforma.remote.ts';
	import { problemaSubdominio, sugerirSubdominio } from '#lib/modulos/plataforma/subdominio.ts';

	const empresas = $derived(await getEmpresasPlataforma());
	const config = $derived(await getConfigPlataforma());
	const dominio = $derived(config.dominio);
	const campos = crearEmpresaPlataforma.fields;

	let creando = $state(false);
	let modulosNueva = $state<string[]>([...TODOS_LOS_MODULOS]);
	let editando = $state<EmpresaPlataforma | null>(null);
	let modulosEdicion = $state<string[]>([]);
	let subdominioEdicion = $state('');
	let subdominioTocado = $state(false);
	let facturacionEdicion = $state<'suscripcion' | 'exenta'>('suscripcion');
	let precioEdicion = $state<number | null>(null);
	let pruebaEdicion = $state('');
	let guardando = $state(false);

	const ETIQUETA_ACCESO = {
		libre: { texto: 'Exenta', clase: 'badge-ghost' },
		vigente: { texto: 'Al día', clase: 'badge-success' },
		gracia: { texto: 'En gracia', clase: 'badge-warning' },
		bloqueada: { texto: 'Bloqueada', clase: 'badge-error' }
	} as const;

	const acceso = (empresa: EmpresaPlataforma) =>
		accesoSuscripcion({
			facturacion: empresa.facturacion,
			estado: empresa.suscripcion?.estado ?? null,
			prueba_hasta: empresa.suscripcion?.prueba_hasta ?? null,
			pagado_hasta: empresa.suscripcion?.pagado_hasta ?? null
		});

	const errorSubdominio = $derived(
		subdominioEdicion ? problemaSubdominio(subdominioEdicion) : 'Poné un subdominio'
	);

	const etiqueta = (modulo: string) =>
		CATALOGO_PERMISOS.find((entrada) => entrada.modulo === modulo)?.etiqueta ?? modulo;

	function abrirNueva() {
		modulosNueva = [...TODOS_LOS_MODULOS];
		subdominioTocado = false;
		creando = true;
	}

	function sugerir(evento: Event & { currentTarget: HTMLInputElement }) {
		if (!subdominioTocado) campos.subdominio.set(sugerirSubdominio(evento.currentTarget.value));
	}

	function abrirEdicion(empresa: EmpresaPlataforma) {
		modulosEdicion = [...empresa.modulos];
		subdominioEdicion = empresa.subdominio ?? sugerirSubdominio(empresa.razon_social);
		facturacionEdicion = empresa.facturacion;
		precioEdicion = empresa.suscripcion?.precio_mensual ?? config.precioSugerido;
		pruebaEdicion = empresa.suscripcion?.prueba_hasta
			? fechaInput(empresa.suscripcion.prueba_hasta)
			: '';
		editando = empresa;
	}

	async function guardarEdicion() {
		if (!editando || errorSubdominio) return;
		if (!precioEdicion || precioEdicion <= 0) return toast.error('Poné el precio mensual');
		const empresaId = editando.id;
		const precio = precioEdicion;
		await intentar(
			{
				error: (causa) => mensajeServidor(causa, 'No se pudo guardar la empresa'),
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				await guardarEmpresaPlataforma({
					empresa_id: empresaId,
					subdominio: subdominioEdicion.trim().toLowerCase(),
					modulos: modulosEdicion,
					facturacion: facturacionEdicion,
					precio_mensual: precio,
					prueba_hasta: pruebaEdicion || null
				});
				toast.success('Empresa actualizada');
				editando = null;
			}
		);
	}
</script>

{#snippet encabezado()}
	<th>Empresa</th>
	<th class="hidden md:table-cell">Módulos</th>
	<th>Suscripción</th>
	<th class="text-right">Usuarios</th>
	<th class="hidden md:table-cell">Último acceso</th>
	<th class="w-0"></th>
{/snippet}
{#snippet fila(empresa: EmpresaPlataforma)}
	{@const estado = acceso(empresa)}
	<td>
		<div class="font-medium">{empresa.razon_social}</div>
		<div class="text-xs text-suave">
			{empresa.cuit ? `CUIT ${empresa.cuit}` : 'Sin CUIT'} · #{empresa.id}
		</div>
		{#if empresa.subdominio && dominio}
			<a
				class="link text-xs link-primary"
				href={`https://${empresa.subdominio}.${dominio}`}
				target="_blank"
				rel="noopener noreferrer"
			>
				{empresa.subdominio}.{dominio}
			</a>
		{:else if empresa.subdominio}
			<div class="font-mono text-xs text-suave">{empresa.subdominio}</div>
		{:else}
			<div class="text-xs text-warning">Sin subdominio</div>
		{/if}
	</td>
	<td class="hidden md:table-cell">
		{#if empresa.modulos.length === TODOS_LOS_MODULOS.length}
			<span class="badge badge-soft badge-sm badge-success">Todos</span>
		{:else}
			<div class="flex flex-wrap gap-1">
				{#each empresa.modulos as modulo (modulo)}
					<span class="badge badge-ghost badge-sm">{etiqueta(modulo)}</span>
				{:else}
					<span class="text-tenue">Solo la base</span>
				{/each}
			</div>
		{/if}
	</td>
	<td>
		<span class="badge badge-soft badge-sm {ETIQUETA_ACCESO[estado.tipo].clase}">
			{ETIQUETA_ACCESO[estado.tipo].texto}
		</span>
		{#if empresa.facturacion === 'suscripcion' && empresa.suscripcion}
			<div class="mt-1 text-xs text-suave">
				{formatearMoneda(empresa.suscripcion.precio_mensual, 'ARS')}/mes
				{#if estado.tipo !== 'libre' && estado.hasta}
					· hasta {formatearFecha(estado.hasta)}
				{/if}
				{#if empresa.suscripcion.estado === 'prueba'}· prueba{/if}
				{#if empresa.suscripcion.mp_estado === 'authorized'}· débito activo{/if}
			</div>
		{/if}
	</td>
	<td class="text-right tabular-nums">{empresa.usuarios}</td>
	<td class="hidden text-suave md:table-cell">
		{empresa.ultimo_acceso ? fechaRelativa(empresa.ultimo_acceso) : 'Nunca'}
	</td>
	<td>
		<button class="btn btn-ghost btn-sm" onclick={() => abrirEdicion(empresa)}>Editar</button>
	</td>
{/snippet}

<PageLayout>
	<header class="encabezado-fijo flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="titulo-pagina">Empresas</h1>
			<p class="text-sm text-suave">Empresas que usan el sistema. Solo vos ves esta pantalla.</p>
		</div>
		<button class="btn btn-primary btn-sm" onclick={abrirNueva}>
			<Icono nombre="mas_simple" /> Nueva empresa
		</button>
	</header>

	<div class="card overflow-hidden">
		<Table data={empresas} header={encabezado} row={fila} emptyMessage="No hay empresas" />
	</div>
</PageLayout>

<Modal
	bind:open={creando}
	lateral
	titulo="Nueva empresa"
	descripcion="Se crea con los roles y estados de siempre y con su primer usuario administrador."
	accion={{
		etiqueta: 'Crear empresa',
		form: 'empresa-form',
		pendiente: !!crearEmpresaPlataforma.pending
	}}
>
	<form
		id="empresa-form"
		{...crearEmpresaPlataforma.enhance(
			alEnviar({
				exito: 'Empresa creada',
				invalido: 'Revisá los datos de la empresa',
				error: (causa) => mensajeServidor(causa, 'No se pudo crear la empresa'),
				despues: (instancia) => {
					instancia.element.reset();
					creando = false;
				}
			})
		)}
	>
		<FormFieldWrapper id="razon_social" label="Razón social" required>
			<input
				id="razon_social"
				class="input"
				{...campos.razon_social.as('text')}
				oninput={sugerir}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper
			id="subdominio"
			label="Subdominio"
			required
			ayuda={dominio
				? `Van a entrar por ${campos.subdominio.value() || '…'}.${dominio}`
				: undefined}
		>
			<input
				id="subdominio"
				class="input font-mono"
				autocomplete="off"
				{...campos.subdominio.as('text')}
				onkeydown={() => (subdominioTocado = true)}
			/>
			{#each campos.subdominio.issues() ?? [] as issue (issue.message)}
				<p class="text-sm text-error">{issue.message}</p>
			{/each}
		</FormFieldWrapper>
		<div class="grid gap-x-3 sm:grid-cols-2">
			<FormFieldWrapper id="cuit" label="CUIT">
				<input
					id="cuit"
					class="input"
					inputmode="numeric"
					{...crearEmpresaPlataforma.fields.cuit.as('text')}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="email" label="Email">
				<input id="email" class="input" {...crearEmpresaPlataforma.fields.email.as('email')} />
			</FormFieldWrapper>
		</div>

		<div class="divider my-2 text-xs text-suave">Administrador</div>
		<div class="grid gap-x-3 sm:grid-cols-2">
			<FormFieldWrapper id="nombre" label="Nombre" required>
				<input id="nombre" class="input" {...crearEmpresaPlataforma.fields.nombre.as('text')} />
			</FormFieldWrapper>
			<FormFieldWrapper id="apellido" label="Apellido">
				<input id="apellido" class="input" {...crearEmpresaPlataforma.fields.apellido.as('text')} />
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper id="username" label="Nombre de usuario" required>
			<input
				id="username"
				class="input"
				autocomplete="off"
				{...crearEmpresaPlataforma.fields.username.as('text')}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper
			id="password"
			label="Contraseña"
			required
			ayuda="Pasásela al cliente para que entre y la cambie."
		>
			<input
				id="password"
				class="input"
				autocomplete="new-password"
				{...crearEmpresaPlataforma.fields.password.as('password')}
			/>
		</FormFieldWrapper>

		<FormFieldWrapper
			id="precio_mensual"
			label="Precio mensual (ARS)"
			required
			ayuda="Arranca con 14 días de prueba gratis."
		>
			<input
				id="precio_mensual"
				class="input"
				inputmode="decimal"
				{...campos.precio_mensual.as(
					'text',
					config.precioSugerido ? String(config.precioSugerido) : ''
				)}
			/>
			{#each campos.precio_mensual.issues() ?? [] as issue (issue.message)}
				<p class="text-sm text-error">{issue.message}</p>
			{/each}
		</FormFieldWrapper>

		<SelectorModulos
			bind:seleccionados={modulosNueva}
			campo={(modulo) => campos.modulos.as('checkbox', modulo)}
		/>
		<FormErrors form={crearEmpresaPlataforma} />
	</form>
</Modal>

<Modal
	open={!!editando}
	lateral
	titulo={editando ? `Editar ${editando.razon_social}` : 'Editar empresa'}
	descripcion="Los módulos que se apagan desaparecen del menú y dejan de responder para todos sus usuarios. Los datos se conservan."
	alCerrar={() => (editando = null)}
	accion={{
		etiqueta: 'Guardar cambios',
		onclick: guardarEdicion,
		pendiente: guardando,
		deshabilitada: !!errorSubdominio
	}}
>
	<FormFieldWrapper
		id="subdominio_edicion"
		label="Subdominio"
		required
		ayuda="Si lo cambiás, la dirección anterior deja de funcionar y sus usuarios tienen que volver a entrar."
	>
		<input
			id="subdominio_edicion"
			class="input font-mono"
			autocomplete="off"
			bind:value={subdominioEdicion}
		/>
		{#if subdominioEdicion && errorSubdominio}
			<p class="text-sm text-error">{errorSubdominio}</p>
		{/if}
	</FormFieldWrapper>
	<fieldset class="fieldset">
		<legend class="fieldset-legend">Suscripción</legend>
		<label class="label text-base-content">
			<input
				type="checkbox"
				class="toggle toggle-sm"
				checked={facturacionEdicion === 'exenta'}
				onchange={(evento) =>
					(facturacionEdicion = evento.currentTarget.checked ? 'exenta' : 'suscripcion')}
			/>
			Exenta: no paga ni se bloquea
		</label>
	</fieldset>
	{#if facturacionEdicion === 'suscripcion'}
		<div class="grid gap-x-3 sm:grid-cols-2">
			<FormFieldWrapper
				id="precio_edicion"
				label="Precio mensual (ARS)"
				required
				ayuda="Si ya tiene débito activo, Mercado Pago cobra el nuevo precio desde el próximo mes."
			>
				<input
					id="precio_edicion"
					class="input"
					type="number"
					min="1"
					step="any"
					bind:value={precioEdicion}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper
				id="prueba_edicion"
				label="Prueba hasta"
				ayuda="Extendela para darle más días sin pagar."
			>
				<input id="prueba_edicion" class="input" type="date" bind:value={pruebaEdicion} />
			</FormFieldWrapper>
		</div>
	{/if}
	<SelectorModulos bind:seleccionados={modulosEdicion} />
</Modal>
