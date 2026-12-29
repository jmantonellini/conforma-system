<script lang="ts">
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';
	import ContactoRapido from '#lib/modulos/contactos/componentes/ContactoRapido.svelte';
	import { page } from '$app/state';
	import { FormFieldWrapper, Modal, SearchSelect } from '#lib/ui/index.ts';
	import { provincias } from '#lib/ui/direcciones.ts';
	import type { Option } from '#lib/ui/SearchSelect.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { can } from '#lib/utils/permissions.ts';
	import {
		buscarClientesLugar,
		getLugares,
		getSupervisores,
		guardarLugar
	} from '../lugares.remote';
	import { leerCoordenadas } from '../ubicacion';

	type Lugar = Awaited<ReturnType<typeof getLugares>>['data'][number];

	const depositos = $derived(await getDepositosOpciones());
	const supervisores = $derived(await getSupervisores());
	const puedeCrearCliente = $derived(
		can(page.data.user, page.data.permisos, 'contactos', 'create')
	);

	const vacio = () => ({
		nombre: '',
		deposito: '',
		direccion: '',
		localidad: '',
		provincia: '',
		coordenadas: '',
		observaciones: '',
		responsables: [] as number[],
		activo: true
	});

	let abierto = $state(false);
	let guardando = $state(false);
	let editando = $state<Lugar | null>(null);
	let datos = $state(vacio());
	let cliente = $state('');
	let clientes = $state<Option[]>([]);
	let contactoRapido = $state<ContactoRapido>();
	let solicitud = 0;

	const opcionesDeposito = $derived(
		editando && !depositos.some((d) => d.id === editando?.deposito_id)
			? [...depositos, { id: editando.deposito_id, nombre: `${editando.deposito} (inactivo)` }]
			: depositos
	);
	const opcionesSupervisor = $derived([
		...supervisores,
		...(editando?.responsables ?? []).filter((r) => !supervisores.some((s) => s.id === r.id))
	]);
	const coordenadasInvalidas = $derived(
		!!datos.coordenadas.trim() && !leerCoordenadas(datos.coordenadas)
	);

	export function abrir(lugar: Lugar | null) {
		editando = lugar;
		cliente = lugar ? String(lugar.contacto_id) : '';
		clientes = lugar ? [{ value: cliente, label: lugar.cliente }] : [];
		datos = lugar
			? {
					nombre: lugar.nombre,
					deposito: String(lugar.deposito_id),
					direccion: lugar.direccion ?? '',
					localidad: lugar.localidad ?? '',
					provincia: lugar.provincia ?? '',
					coordenadas: lugar.latitud === null ? '' : `${lugar.latitud}, ${lugar.longitud}`,
					observaciones: lugar.observaciones ?? '',
					responsables: lugar.responsables.map((responsable) => responsable.id),
					activo: lugar.activo
				}
			: { ...vacio(), deposito: String(depositos.find((d) => d.predeterminado)?.id ?? '') };
		abierto = true;
	}

	async function buscarClientes(texto: string) {
		const actual = ++solicitud;
		const encontrados = await buscarClientesLugar(texto);
		if (actual !== solicitud) return;
		clientes = encontrados.map(({ id, razon_social, cuit }) => ({
			value: String(id),
			label: razon_social,
			detalle: cuit ?? undefined
		}));
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando) return;
		guardando = true;
		try {
			const { deposito, ...campos } = datos;
			await guardarLugar({
				...campos,
				id: editando?.id,
				contacto_id: Number(cliente),
				deposito_id: Number(deposito)
			}).updates(getLugares);
			toast.success(editando ? 'Lugar actualizado' : 'Lugar creado');
			abierto = false;
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar el lugar'));
		} finally {
			guardando = false;
		}
	}
</script>

<Modal
	bind:open={abierto}
	lateral
	titulo={editando ? 'Editar lugar' : 'Nuevo lugar'}
	descripcion="Una sucursal, edificio u obra del cliente donde se entregan insumos."
	accion={{
		etiqueta: editando ? 'Guardar cambios' : 'Crear lugar',
		form: 'lugar-form',
		pendiente: guardando,
		deshabilitada: !datos.nombre.trim() || !cliente || !datos.deposito || coordenadasInvalidas
	}}
>
	<form id="lugar-form" onsubmit={guardar}>
		<SearchSelect
			id="lugar-cliente"
			label="Cliente"
			required
			placeholder="Buscar por nombre o CUIT..."
			options={clientes}
			field={{ value: () => cliente, set: (valor) => (cliente = valor) }}
			onSearch={buscarClientes}
			onCreate={puedeCrearCliente ? (texto) => contactoRapido?.abrir(texto) : undefined}
			createLabel="Crear nuevo cliente"
		/>
		<FormFieldWrapper id="lugar-nombre" label="Nombre del lugar" required>
			<input
				id="lugar-nombre"
				class="input w-full"
				maxlength="120"
				placeholder="Sucursal Centro"
				bind:value={datos.nombre}
			/>
		</FormFieldWrapper>
		<FormFieldWrapper id="lugar-deposito" label="Depósito que lo abastece" required>
			<select id="lugar-deposito" class="select w-full" bind:value={datos.deposito}>
				{#each opcionesDeposito as opcion (opcion.id)}
					<option value={String(opcion.id)}>{opcion.nombre}</option>
				{/each}
			</select>
		</FormFieldWrapper>
		<FormFieldWrapper id="lugar-direccion" label="Dirección">
			<input
				id="lugar-direccion"
				class="input w-full"
				maxlength="200"
				placeholder="Av. Colón 1234"
				bind:value={datos.direccion}
			/>
		</FormFieldWrapper>
		<div class="grid gap-x-3 sm:grid-cols-2">
			<FormFieldWrapper id="lugar-localidad" label="Localidad">
				<input
					id="lugar-localidad"
					class="input w-full"
					maxlength="100"
					bind:value={datos.localidad}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper id="lugar-provincia" label="Provincia">
				<select id="lugar-provincia" class="select w-full" bind:value={datos.provincia}>
					<option value="">Sin indicar</option>
					{#each provincias as provincia (provincia)}
						<option value={provincia}>{provincia}</option>
					{/each}
				</select>
			</FormFieldWrapper>
		</div>
		<FormFieldWrapper
			id="lugar-coordenadas"
			label="Coordenadas"
			ayuda="Opcional, si la dirección no alcanza para ubicarlo. Se copian de Google Maps."
			error={coordenadasInvalidas ? 'Tienen que ser como -31.4201, -64.1888' : undefined}
		>
			<input
				id="lugar-coordenadas"
				class="input w-full"
				placeholder="-31.4201, -64.1888"
				bind:value={datos.coordenadas}
			/>
		</FormFieldWrapper>
		<fieldset class="fieldset">
			<legend class="fieldset-legend">Supervisores</legend>
			<div class="max-h-48 overflow-y-auto rounded-field border border-base-300 p-2">
				{#each opcionesSupervisor as supervisor (supervisor.id)}
					<label class="label w-full py-1 text-base-content">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							value={supervisor.id}
							bind:group={datos.responsables}
						/>
						{supervisor.nombre}
					</label>
				{/each}
			</div>
		</fieldset>
		<FormFieldWrapper id="lugar-observaciones" label="Observaciones">
			<textarea
				id="lugar-observaciones"
				class="textarea w-full"
				rows="2"
				maxlength="1000"
				placeholder="Horario de recepción, por dónde se entra..."
				bind:value={datos.observaciones}></textarea>
		</FormFieldWrapper>
		{#if editando}
			<label class="label gap-2 text-base-content">
				<input type="checkbox" class="checkbox checkbox-sm" bind:checked={datos.activo} />
				Activo
			</label>
		{/if}
	</form>
</Modal>

<ContactoRapido
	bind:this={contactoRapido}
	onCreado={(contacto) => {
		clientes = [{ value: String(contacto.id), label: contacto.razon_social }];
		cliente = String(contacto.id);
	}}
/>
