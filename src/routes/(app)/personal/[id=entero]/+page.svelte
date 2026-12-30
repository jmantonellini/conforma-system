<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		EncabezadoDetalle,
		Historial,
		PageLayout,
		Persona,
		Seccion,
		deRuta
	} from '#lib/ui/index.ts';
	import ArchivosAdjuntos from '#lib/modulos/adjuntos/componentes/ArchivosAdjuntos.svelte';
	import BajaDialog from '#lib/modulos/personal/componentes/BajaDialog.svelte';
	import ReingresoDialog from '#lib/modulos/personal/componentes/ReingresoDialog.svelte';
	import { antiguedad, edad } from '#lib/modulos/personal/antiguedad.ts';
	import { getFichaEmpleado } from '#lib/modulos/personal/personal.remote.ts';
	import { nombreCompleto } from '#lib/modulos/personal/tipos.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';

	const id = deRuta('/(app)/personal/[id=entero]', ({ id }) => id);
	const empleado = $derived(await getFichaEmpleado(id()));
	const puedeEditar = $derived(can(page.data.user, page.data.permisos, 'personal', 'edit'));
	const deBaja = $derived(empleado.activo === false);
	const anios = $derived(edad(empleado.fecha_nacimiento));
	const tiempo = $derived(antiguedad(empleado.fecha_ingreso, empleado.fecha_baja));
	const horas = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

	const trabajo = $derived([
		['Legajo', empleado.legajo],
		['Departamento', empleado.departamento],
		['Puesto', empleado.puesto],
		['Zona', empleado.zona],
		['Convenio', empleado.convenio],
		['Categoría', empleado.categoria],
		[
			'Horas semanales',
			empleado.horas_semanales === null ? null : horas.format(empleado.horas_semanales)
		],
		['Ingreso', empleado.fecha_ingreso && formatearFecha(empleado.fecha_ingreso)],
		['Antigüedad', tiempo]
	]);

	let baja = $state<BajaDialog>();
	let reingreso = $state<ReingresoDialog>();
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo={nombreCompleto(empleado)}
		subtitulo={[empleado.puesto, empleado.departamento].filter(Boolean).join(' · ')}
		volver={{ href: '/personal', etiqueta: 'Empleados' }}
		estado={deBaja
			? { nombre: 'De baja', color: 'neutral' }
			: { nombre: 'Activo', color: 'success' }}
	>
		{#snippet menu()}
			{#if puedeEditar && deBaja}
				<li><button onclick={() => baja?.abrir()}>Corregir la baja</button></li>
			{:else if puedeEditar}
				<li><button class="text-error" onclick={() => baja?.abrir()}>Dar de baja</button></li>
			{/if}
		{/snippet}
		{#snippet acciones()}
			{#if puedeEditar}
				<a class="btn btn-sm" href={resolve(`personal/${empleado.id}/editar`)}>Editar</a>
				{#if deBaja}
					<button class="btn btn-primary btn-sm" onclick={() => reingreso?.abrir()}>
						Reincorporar
					</button>
				{/if}
			{/if}
		{/snippet}
	</EncabezadoDetalle>

	{#if deBaja}
		<div role="note" class="alert alert-soft">
			<span>
				{empleado.fecha_baja
					? `De baja desde el ${formatearFecha(empleado.fecha_baja)}`
					: 'De baja, sin fecha registrada'}{empleado.motivo_baja
					? ` · ${empleado.motivo_baja}`
					: ''}
			</span>
		</div>
	{/if}

	<div class="grid items-start gap-pagina lg:grid-cols-[2fr_1fr]">
		<div class="flex min-w-0 flex-col gap-pagina">
			<Seccion titulo="Trabajo">
				<dl class="datos">
					{#each trabajo as [etiqueta, valor] (etiqueta)}
						<div>
							<dt>{etiqueta}</dt>
							<dd>{valor ?? '—'}</dd>
						</div>
					{/each}
					<div>
						<dt>Responsable</dt>
						<dd>
							{#if empleado.jefe_id}
								<a class="link link-primary" href={resolve(`personal/${empleado.jefe_id}`)}>
									{empleado.jefe}
								</a>
							{:else}
								—
							{/if}
						</dd>
					</div>
				</dl>
			</Seccion>

			<Seccion titulo="Datos personales">
				<dl class="datos">
					<div>
						<dt>DNI</dt>
						<dd>{empleado.dni ?? '—'}</dd>
					</div>
					<div>
						<dt>Nacimiento</dt>
						<dd>
							{formatearFecha(empleado.fecha_nacimiento)}
							{#if anios !== null}<span class="text-suave">({anios} años)</span>{/if}
						</dd>
					</div>
					<div>
						<dt>Teléfono</dt>
						<dd>
							{#if empleado.telefono}
								<a class="link link-primary" href="tel:{empleado.telefono}">{empleado.telefono}</a>
							{:else}
								—
							{/if}
						</dd>
					</div>
					<div>
						<dt>Email</dt>
						<dd>
							{#if empleado.email}
								<a class="link link-primary" href="mailto:{empleado.email}">{empleado.email}</a>
							{:else}
								—
							{/if}
						</dd>
					</div>
					<div>
						<dt>Dirección</dt>
						<dd>{empleado.direccion ?? '—'}</dd>
					</div>
				</dl>
			</Seccion>

			{#if empleado.notas}
				<Seccion titulo="Notas">
					<p class="text-sm whitespace-pre-line">{empleado.notas}</p>
				</Seccion>
			{/if}

			<ArchivosAdjuntos
				tipo="empleado"
				entidadId={empleado.id}
				adjuntos={empleado.adjuntos}
				titulo="Documentos"
				descripcion="Contrato, DNI, alta temprana, certificados."
				vacio="Sin documentos cargados."
			/>
		</div>

		<div class="flex min-w-0 flex-col gap-pagina">
			{#if empleado.aCargo.length}
				<Seccion titulo="A cargo" descripcion={`${empleado.aCargo.length} en total`}>
					<ul class="flex flex-col gap-2 text-sm">
						{#each empleado.aCargo as persona (persona.id)}
							<li>
								<a class="hover:text-primary" href={resolve(`personal/${persona.id}`)}>
									<Persona nombre={persona.nombre} apellido={persona.apellido} />
								</a>
								{#if persona.puesto}<span class="secundario">{persona.puesto}</span>{/if}
							</li>
						{/each}
					</ul>
				</Seccion>
			{/if}
			<Seccion titulo="Acceso al sistema">
				<p class="text-sm">
					{#if empleado.usuario}
						<span class="font-mono">{empleado.usuario.username}</span>
						{#if empleado.usuario.activo === false}
							<span class="badge badge-ghost badge-sm">Desactivado</span>
						{/if}
					{:else}
						<span class="text-suave">No tiene usuario.</span>
					{/if}
				</p>
			</Seccion>
			<Seccion titulo="Historial">
				<Historial eventos={empleado.historial} />
			</Seccion>
		</div>
	</div>
</PageLayout>

<BajaDialog bind:this={baja} {empleado} />
<ReingresoDialog bind:this={reingreso} {empleado} />
