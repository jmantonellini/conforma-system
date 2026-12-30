<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { intentar } from '#lib/ui/acciones.ts';
	import { FormFecha, FormSelect, FormTexto, Icono, SearchSelect, Seccion } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { parsearNumeroDecimal } from '#lib/utils/precios.ts';
	import type { OrdenEntregaCompleta } from '../consultas.server';
	import { getSupervisores } from '../lugares.remote';
	import {
		buscarInsumosEntrega,
		buscarLugaresEntrega,
		getDepositosEntrega,
		getPresentacionesEntrega,
		getTopeDelPedido,
		guardarOrdenEntrega
	} from '../ordenes.remote';

	import AvisoTope from './AvisoTope.svelte';
	import type { TopeVisible } from '../tope';

	type Presentacion = { id: number; nombre: string; factor: number };
	type Linea = {
		clave: number;
		insumo_id: number;
		codigo: string;
		nombre: string;
		unidad: string;
		presentacion_id: string;
		presentaciones: Presentacion[];
		cantidad: string;
	};

	let { inicial }: { inicial?: OrdenEntregaCompleta } = $props();

	const ESPERA_TOPE = 400;
	const veTodos = ['todos', 'preparar'].some((accion) =>
		can(page.data.user, page.data.permisos, 'entregas', accion)
	);
	const depositos = $derived(await getDepositosEntrega());
	const supervisores = $derived(await getSupervisores());
	let claves = 0;

	const datos = await (async () => {
		const orden = inicial;
		const disponibles = orden
			? await getPresentacionesEntrega(orden.lineas.map((linea) => linea.insumo_id))
			: [];
		return {
			lugar: orden ? String(orden.lugar_id) : '',
			lugares: orden
				? [
						{
							value: String(orden.lugar_id),
							label: orden.lugar.nombre,
							detalle: orden.cliente.razon_social
						}
					]
				: [],
			deposito: orden ? String(orden.deposito_id) : '',
			supervisor: orden?.supervisor_id ? String(orden.supervisor_id) : '',
			entrega: orden?.fecha_entrega ? fechaInput(orden.fecha_entrega) : '',
			ordenCompra: orden?.orden_compra_cliente ?? '',
			notas: orden?.notas ?? '',
			lineas: (orden?.lineas ?? []).map<Linea>((linea) => ({
				clave: ++claves,
				insumo_id: linea.insumo_id,
				codigo: linea.codigo,
				nombre: linea.nombre,
				unidad: linea.unidad_base,
				presentacion_id: linea.presentacion_id ? String(linea.presentacion_id) : '',
				presentaciones: disponibles.filter(
					(p) => p.insumo_id === linea.insumo_id && (p.activo || p.id === linea.presentacion_id)
				),
				cantidad: String(linea.cantidad)
			}))
		};
	})();

	let lugar = $state(datos.lugar);
	let lugares = $state(datos.lugares);
	let encontrados: Awaited<ReturnType<typeof buscarLugaresEntrega>> = [];
	let deposito = $state(datos.deposito);
	let supervisor = $state(datos.supervisor);
	let entrega = $state(datos.entrega);
	let ordenCompra = $state(datos.ordenCompra);
	let notas = $state(datos.notas);
	let lineas = $state<Linea[]>(datos.lineas);
	let sugeridos = $state<Awaited<ReturnType<typeof buscarInsumosEntrega>>>([]);
	let guardando = $state(false);

	const numero = (texto: string) => parsearNumeroDecimal(texto) ?? 0;

	let tope = $state.raw<TopeVisible | null>(null);
	const pedido = $derived(
		lineas.map((linea) => ({
			insumo_id: linea.insumo_id,
			presentacion_id: Number(linea.presentacion_id) || null,
			cantidad: numero(linea.cantidad)
		}))
	);

	$effect(() => {
		const consulta = {
			lugar_id: Number(lugar),
			orden_id: inicial?.id,
			lineas: pedido.filter((linea) => linea.cantidad >= 0.001)
		};
		let vigente = true;
		const espera = setTimeout(async () => {
			const nuevo = consulta.lugar_id ? await getTopeDelPedido(consulta).catch(() => null) : null;
			if (vigente) tope = nuevo;
		}, ESPERA_TOPE);
		return () => {
			vigente = false;
			clearTimeout(espera);
		};
	});

	async function buscarLugares(texto: string) {
		encontrados = await buscarLugaresEntrega(texto);
		lugares = encontrados.map(({ id, nombre, cliente }) => ({
			value: String(id),
			label: nombre,
			detalle: cliente
		}));
	}

	function elegirLugar(valor: string) {
		lugar = valor;
		const elegido = encontrados.find(({ id }) => String(id) === valor);
		if (!elegido) return;
		deposito = String(elegido.deposito_id);
		supervisor = String(elegido.responsables[0]?.id ?? '');
	}

	function agregar(valor: string) {
		const insumo = sugeridos.find(({ id }) => String(id) === valor);
		if (!insumo) return;
		const repetida = lineas.find((linea) => linea.insumo_id === insumo.id);
		if (repetida) {
			repetida.cantidad = String(numero(repetida.cantidad) + 1);
			return;
		}
		lineas.push({
			clave: ++claves,
			insumo_id: insumo.id,
			codigo: insumo.codigo,
			nombre: insumo.nombre,
			unidad: insumo.unidad,
			presentacion_id: '',
			presentaciones: insumo.presentaciones,
			cantidad: '1'
		});
	}

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando) return;
		if (!lugar) return toast.error('Elegí el lugar');
		if (!lineas.length) return toast.error('Agregá al menos un insumo');
		if (lineas.some((linea) => numero(linea.cantidad) <= 0)) {
			return toast.error('Todas las cantidades tienen que ser mayores a cero');
		}
		await intentar(
			{
				exito: inicial ? 'Orden actualizada' : 'Orden de entrega creada',
				error: 'No se pudo guardar la orden',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				const { id } = await guardarOrdenEntrega({
					id: inicial?.id,
					lugar_id: Number(lugar),
					deposito_id: Number(deposito) || undefined,
					supervisor_id: Number(supervisor) || null,
					fecha_entrega: entrega || undefined,
					orden_compra_cliente: ordenCompra,
					notas,
					lineas: pedido
				});
				await goto(resolve(`entregas/${id}`));
			}
		);
	}
</script>

<form class="flex flex-col gap-pagina" onsubmit={guardar}>
	<Seccion titulo="Datos de la orden">
		<div class="grid gap-bloque md:grid-cols-4">
			<div class="md:col-span-2">
				<SearchSelect
					id="entrega-lugar"
					label="Lugar"
					required
					placeholder="Buscar por lugar, cliente o dirección..."
					options={lugares}
					field={{ value: () => lugar, set: elegirLugar }}
					onSearch={buscarLugares}
				/>
			</div>
			<FormFecha label="Para el" id="entrega-fecha" bind:value={entrega} />
			<FormTexto
				label="Orden de compra del cliente"
				id="entrega-oc"
				maxlength={60}
				placeholder="Si la mandó"
				bind:value={ordenCompra}
			/>
			{#if veTodos}
				{#if depositos.length > 1}
					<FormSelect
						label="Depósito"
						id="entrega-deposito"
						contenedor="md:col-span-2"
						bind:value={deposito}
						lista={depositos}
					/>
				{/if}
				<FormSelect
					label="Supervisor"
					id="entrega-supervisor"
					contenedor="md:col-span-2"
					bind:value={supervisor}
					vacia="Sin asignar"
					lista={supervisores}
				/>
			{/if}
		</div>
	</Seccion>

	<Seccion titulo="Insumos">
		<SearchSelect
			id="entrega-insumo"
			label="Agregar insumo"
			placeholder="Buscar por código, nombre o marca..."
			options={sugeridos.map(({ id, nombre, codigo }) => ({
				value: String(id),
				label: nombre,
				detalle: codigo
			}))}
			field={{ value: () => '', set: agregar }}
			onSearch={async (texto) => {
				sugeridos = await buscarInsumosEntrega(texto);
			}}
		/>
		{#if lineas.length}
			<ul class="divide-y divide-base-300">
				{#each lineas as linea, i (linea.clave)}
					{@const presentacion = linea.presentaciones.find(
						(p) => String(p.id) === linea.presentacion_id
					)}
					<li class="flex flex-wrap items-center gap-grupo py-celda">
						<div class="min-w-48 flex-1">
							<p>{linea.nombre}</p>
							<p class="secundario font-mono">{linea.codigo}</p>
						</div>
						<input
							class="numero input w-24"
							aria-label={`Cantidad de ${linea.nombre}`}
							inputmode="decimal"
							required
							bind:value={linea.cantidad}
						/>
						<div class="w-44">
							{#if linea.presentaciones.length}
								<select
									class="select w-full"
									aria-label={`Presentación de ${linea.nombre}`}
									bind:value={linea.presentacion_id}
								>
									<option value="">{linea.unidad}</option>
									{#each linea.presentaciones as opcion (opcion.id)}
										<option value={String(opcion.id)}>{opcion.nombre}</option>
									{/each}
								</select>
								{#if presentacion}
									<p class="secundario mt-1 tabular-nums">
										{textoEquivalencia(numero(linea.cantidad), presentacion.factor, linea.unidad)}
									</p>
								{/if}
							{:else}
								<span class="text-sm text-suave">{linea.unidad}</span>
							{/if}
						</div>
						<button
							type="button"
							class="btn btn-square btn-ghost btn-sm"
							aria-label={`Quitar ${linea.nombre}`}
							onclick={() => lineas.splice(i, 1)}
						>
							<Icono nombre="cerrar" />
						</button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-suave">Buscá los insumos que pidió el cliente.</p>
		{/if}
	</Seccion>

	<Seccion titulo="Notas" descripcion="Las ve el depósito al preparar. No salen en el remito.">
		<textarea
			class="textarea w-full"
			aria-label="Notas"
			rows="3"
			maxlength="2000"
			placeholder="Entregar antes de las 10, dejar en portería..."
			bind:value={notas}></textarea>
	</Seccion>

	<AvisoTope {tope} />

	<div class="flex justify-end gap-grupo">
		<a
			class="btn btn-ghost btn-sm"
			href={inicial ? resolve(`entregas/${inicial.id}`) : resolve('entregas')}
		>
			Cancelar
		</a>
		<button class="btn btn-primary btn-sm" disabled={guardando}>
			{#if guardando}<span class="loading loading-xs loading-spinner"></span>{/if}
			{inicial ? 'Guardar cambios' : 'Crear orden'}
		</button>
	</div>
</form>
