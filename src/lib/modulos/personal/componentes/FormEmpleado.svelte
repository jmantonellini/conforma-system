<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Envio } from '#lib/ui/envio.svelte.ts';
	import { FormFecha, FormSelect, FormTexto, SearchSelect, Seccion } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import { getOpcionesPersonal, guardarEmpleado, type getFichaEmpleado } from '../personal.remote';
	import { nombreCompleto } from '../tipos';

	type Ficha = Awaited<ReturnType<typeof getFichaEmpleado>>;

	let { inicial }: { inicial?: Ficha } = $props();

	const uid = $props.id();
	const opciones = $derived(await getOpcionesPersonal());
	const dia = (fecha: Date | null | undefined) => (fecha ? fechaInput(fecha) : '');

	let datos = $state(
		untrack(() => ({
			nombre: inicial?.nombre ?? '',
			apellido: inicial?.apellido ?? '',
			legajo: inicial?.legajo ?? '',
			dni: inicial?.dni ?? '',
			email: inicial?.email ?? '',
			telefono: inicial?.telefono ?? '',
			direccion: inicial?.direccion ?? '',
			fecha_nacimiento: dia(inicial?.fecha_nacimiento),
			fecha_ingreso: inicial ? dia(inicial.fecha_ingreso) : fechaInput(),
			zona: inicial?.zona ?? '',
			convenio: inicial?.convenio ?? '',
			categoria: inicial?.categoria ?? '',
			notas: inicial?.notas ?? ''
		}))
	);
	let sede = $state(untrack(() => String(inicial?.sede_id ?? '')));
	let departamento = $state(untrack(() => String(inicial?.departamento_id ?? '')));
	let puesto = $state(untrack(() => String(inicial?.puesto_id ?? '')));
	let jefe = $state(untrack(() => String(inicial?.jefe_id ?? '')));
	let horas = $state(untrack(() => String(inicial?.horas_semanales ?? '').replace('.', ',')));
	const envio = new Envio();

	const elegibles = (
		lista: { id: number; nombre: string; activo: boolean }[],
		actual?: number | null
	) =>
		lista
			.filter((fila) => fila.activo || fila.id === actual)
			.map(({ id, nombre, activo }) => ({ id, nombre: activo ? nombre : `${nombre} (inactivo)` }));
	const responsables = $derived([
		...(inicial?.jefe_id && !opciones.jefes.some(({ id }) => id === inicial.jefe_id)
			? [{ value: String(inicial.jefe_id), label: `${inicial.jefe} (de baja)` }]
			: []),
		...opciones.jefes
			.filter(({ id }) => id !== inicial?.id)
			.map((persona) => ({ value: String(persona.id), label: nombreCompleto(persona) }))
	]);
	const horasInvalidas = $derived.by(() => {
		if (!horas.trim()) return false;
		const valor = parsearNumeroDecimal(horas) ?? 0;
		return valor <= 0 || valor > 168;
	});
	const SUGERENCIAS = $derived({
		zona: opciones.zonas,
		convenio: opciones.convenios,
		categoria: opciones.categorias
	});

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		await envio.intentar({ error: 'No se pudo guardar el empleado' }, async () => {
			const { id } = await guardarEmpleado({
				...datos,
				id: inicial?.id,
				sede_id: Number(sede) || null,
				departamento_id: Number(departamento) || null,
				puesto_id: Number(puesto) || null,
				jefe_id: Number(jefe) || null,
				horas_semanales: horas.trim() ? parsearNumeroDecimal(horas) : null
			});
			toast.success(inicial ? 'Ficha actualizada' : 'Empleado creado');
			await goto(resolve(`personal/${id}`));
		});
	}
</script>

{#each Object.entries(SUGERENCIAS) as [campo, valores] (campo)}
	<datalist id="{uid}-{campo}">
		{#each valores as valor (valor)}<option value={valor}></option>{/each}
	</datalist>
{/each}

<form class="flex flex-col gap-pagina" onsubmit={guardar}>
	<Seccion titulo="Datos personales">
		<div class="grid gap-bloque sm:grid-cols-2 lg:grid-cols-3">
			<FormTexto label="Nombre" maxlength={100} bind:value={datos.nombre} required />
			<FormTexto label="Apellido" maxlength={100} bind:value={datos.apellido} required />
			<FormTexto label="DNI" maxlength={20} inputmode="numeric" bind:value={datos.dni} />
			<FormFecha
				label="Fecha de nacimiento"
				max={fechaInput()}
				bind:value={datos.fecha_nacimiento}
			/>
			<FormTexto label="Teléfono" type="tel" maxlength={60} bind:value={datos.telefono} />
			<FormTexto label="Email" type="email" bind:value={datos.email} />
			<FormTexto
				label="Dirección"
				contenedor="sm:col-span-2 lg:col-span-3"
				maxlength={200}
				bind:value={datos.direccion}
			/>
		</div>
	</Seccion>

	<Seccion titulo="Trabajo">
		<div class="grid gap-bloque sm:grid-cols-2 lg:grid-cols-3">
			<FormTexto label="Legajo" maxlength={20} bind:value={datos.legajo} />
			<FormFecha label="Fecha de ingreso" bind:value={datos.fecha_ingreso} />
			<SearchSelect
				id="{uid}-jefe"
				label="Responsable"
				placeholder="Sin indicar"
				options={responsables}
				field={{ value: () => jefe, set: (valor) => (jefe = valor) }}
			/>
			{#if opciones.sedes.length}
				<FormSelect
					label="Sede"
					vacia="Sin indicar"
					lista={elegibles(opciones.sedes, inicial?.sede_id)}
					bind:value={sede}
				/>
			{/if}
			<FormSelect
				label="Departamento"
				vacia="Sin indicar"
				lista={elegibles(opciones.departamentos, inicial?.departamento_id)}
				bind:value={departamento}
			/>
			<FormSelect
				label="Puesto"
				vacia="Sin indicar"
				lista={elegibles(opciones.puestos, inicial?.puesto_id)}
				bind:value={puesto}
			/>
			<FormTexto label="Zona" list="{uid}-zona" maxlength={80} bind:value={datos.zona} />
			<FormTexto
				label="Convenio"
				list="{uid}-convenio"
				maxlength={100}
				bind:value={datos.convenio}
			/>
			<FormTexto
				label="Categoría"
				list="{uid}-categoria"
				maxlength={100}
				bind:value={datos.categoria}
			/>
			<FormTexto
				label="Horas semanales"
				inputmode="decimal"
				error={horasInvalidas ? 'Entre 0 y 168' : undefined}
				bind:value={horas}
			/>
		</div>
	</Seccion>

	<Seccion>
		<FormTexto
			label="Notas"
			ayuda="Las ve cualquiera que pueda ver Personal."
			rows={4}
			maxlength={4000}
			bind:value={datos.notas}
		/>
	</Seccion>

	<div class="flex justify-end gap-grupo">
		<a class="btn btn-ghost btn-sm" href={resolve(inicial ? `personal/${inicial.id}` : 'personal')}>
			Cancelar
		</a>
		<button
			class="btn btn-primary btn-sm"
			disabled={envio.activo || !datos.nombre.trim() || !datos.apellido.trim() || horasInvalidas}
		>
			{#if envio.activo}<span class="loading loading-xs loading-spinner"></span>{/if}
			{inicial ? 'Guardar cambios' : 'Crear empleado'}
		</button>
	</div>
</form>
