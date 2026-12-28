<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CampoFecha, FormFieldWrapper, Icono, SearchSelect, Seccion } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { MONEDAS, NOMBRE_MONEDA, type Moneda } from '#lib/utils/moneda.ts';
	import {
		formatearDosDecimales,
		formatearMoneda,
		parsearNumeroDecimal,
		redondearPrecio
	} from '#lib/utils/precios.ts';
	import { getDepositosOpciones } from '#lib/modulos/insumos/depositos.remote.ts';
	import { getPresentaciones } from '#lib/modulos/insumos/presentaciones.remote.ts';
	import { convertirPrecio, textoEquivalencia } from '#lib/modulos/insumos/presentaciones.ts';
	import { getDolarBNA } from '#lib/modulos/ventas/moneda.remote.ts';
	import { tieneImportes } from '#lib/utils/permissions.ts';
	import { buscarInsumosCompra, guardarOrdenCompra } from '../compras.remote';
	import SelectorProveedorCompra from './SelectorProveedorCompra.svelte';

	type Inicial = {
		id: number;
		proveedor_id: number;
		fecha: Date;
		fecha_entrega: Date | null;
		moneda: Moneda;
		responsable_id: number | null;
		condiciones: string | null;
		lugar_entrega: string | null;
		deposito_id: number | null;
		observaciones: string | null;
		lineas: {
			id: number;
			insumo_id: number | null;
			insumo_codigo: string | null;
			descripcion: string;
			codigo_proveedor: string | null;
			unidad: string | null;
			unidad_base: string;
			presentacion_id: number | null;
			factor: number;
			cantidad: number;
			precio_unitario: number | null;
		}[];
	};
	type Linea = {
		clave: number;
		id?: number;
		insumo_id: number | null;
		insumo_codigo: string | null;
		descripcion: string;
		codigo_proveedor: string;
		unidad: string;
		unidad_base: string;
		presentacion_id: string;
		cantidad: string;
		precio: string;
		precioBase: number;
	};

	let { inicial }: { inicial?: Inicial } = $props();

	const veImportes = tieneImportes(page.data.user, page.data.permisos, 'compras');
	const empleados = $derived(await getEmpleadosOpciones());
	const presentaciones = $derived(await getPresentaciones());
	const dolar = $derived(await getDolarBNA());
	const depositos = $derived(await getDepositosOpciones());
	let claves = 0;

	const datos = (() => {
		const orden = inicial;
		return {
			proveedor: orden ? String(orden.proveedor_id) : '',
			fecha: fechaInput(orden?.fecha),
			entrega: orden?.fecha_entrega ? fechaInput(orden.fecha_entrega) : '',
			moneda: orden?.moneda ?? ('ARS' as Moneda),
			responsable: orden?.responsable_id
				? String(orden.responsable_id)
				: String(page.data.user?.empleado_id ?? ''),
			condiciones: orden?.condiciones ?? '',
			lugar: orden?.lugar_entrega ?? '',
			deposito: orden?.deposito_id ? String(orden.deposito_id) : '',
			observaciones: orden?.observaciones ?? '',
			lineas: (orden?.lineas ?? []).map<Linea>((l) => ({
				clave: ++claves,
				id: l.id,
				insumo_id: l.insumo_id,
				insumo_codigo: l.insumo_codigo,
				descripcion: l.descripcion,
				codigo_proveedor: l.codigo_proveedor ?? '',
				unidad: l.unidad ?? '',
				unidad_base: l.unidad_base,
				presentacion_id: l.presentacion_id ? String(l.presentacion_id) : '',
				cantidad: String(l.cantidad),
				precio: l.precio_unitario ? formatearDosDecimales(l.precio_unitario) : '',
				precioBase: (l.precio_unitario ?? 0) / l.factor
			}))
		};
	})();

	let proveedorId = $state(datos.proveedor);
	let fecha = $state(datos.fecha);
	let entrega = $state(datos.entrega);
	let moneda = $state<Moneda>(datos.moneda);
	let responsable = $state(datos.responsable);
	let condiciones = $state(datos.condiciones);
	let lugar = $state(datos.lugar);
	let deposito = $derived(
		datos.deposito || String(depositos.find((d) => d.predeterminado)?.id ?? '')
	);
	let observaciones = $state(datos.observaciones);
	let lineas = $state<Linea[]>(datos.lineas);
	let guardando = $state(false);

	let sugeridos = $state<Awaited<ReturnType<typeof buscarInsumosCompra>>>([]);
	let elegido = $state('');

	const numero = (texto: string) => parsearNumeroDecimal(texto) ?? 0;
	const importe = (linea: Linea) => redondearPrecio(numero(linea.cantidad) * numero(linea.precio));
	const total = $derived(redondearPrecio(lineas.reduce((s, l) => s + importe(l), 0)));

	type Sugerido = (typeof sugeridos)[number];

	const opcionesPresentacion = (linea: Linea) =>
		presentaciones.filter(
			(p) => p.insumo_id === linea.insumo_id && (p.activo || String(p.id) === linea.presentacion_id)
		);
	const factorDe = (linea: Linea) =>
		presentaciones.find((p) => String(p.id) === linea.presentacion_id)?.factor ?? 1;

	function precioSugerido(insumo: Sugerido) {
		const [precio, origen] =
			insumo.ultimo_precio !== null
				? [insumo.ultimo_precio, insumo.ultima_moneda ?? moneda]
				: [insumo.costo_base, 'USD' as const];
		return convertirPrecio(precio, origen, moneda, dolar?.venta) ?? 0;
	}

	const textoPrecio = (precio: number) => (precio ? formatearDosDecimales(precio) : '');

	function cambiarPresentacion(linea: Linea, valor: string) {
		linea.presentacion_id = valor;
		linea.precio = textoPrecio(linea.precioBase * factorDe(linea));
	}

	function cambiarPrecio(linea: Linea, valor: string) {
		linea.precio = valor;
		linea.precioBase = numero(valor) / factorDe(linea);
	}

	const opcionesInsumo = $derived(
		sugeridos.map((insumo) => ({
			value: String(insumo.id),
			label: `${insumo.codigo} · ${insumo.nombre}`,
			detalle: [
				insumo.controla_stock ? `Stock ${insumo.stock} ${insumo.unidad}` : null,
				veImportes && precioSugerido(insumo)
					? `${insumo.ultimo_precio !== null ? 'Último' : 'Costo'} ${formatearMoneda(precioSugerido(insumo), moneda)}`
					: null
			]
				.filter(Boolean)
				.join(' · ')
		}))
	);

	async function buscarInsumos(termino: string) {
		sugeridos = await buscarInsumosCompra({
			busqueda: termino,
			proveedor_id: Number(proveedorId) || undefined
		});
	}

	function agregarInsumo(valor: string) {
		const insumo = sugeridos.find((i) => String(i.id) === valor);
		elegido = '';
		if (!insumo) return;
		const repetida = lineas.find((l) => l.insumo_id === insumo.id);
		if (repetida) {
			repetida.cantidad = String(numero(repetida.cantidad) + 1);
			return;
		}
		const precioBase = precioSugerido(insumo);
		const habitual = presentaciones.find(
			(p) => p.id === insumo.ultima_presentacion_id && p.insumo_id === insumo.id && p.activo
		);
		lineas.push({
			clave: ++claves,
			insumo_id: insumo.id,
			insumo_codigo: insumo.codigo,
			descripcion: insumo.nombre,
			codigo_proveedor: insumo.codigo_proveedor ?? '',
			unidad: insumo.unidad,
			unidad_base: insumo.unidad,
			presentacion_id: habitual ? String(habitual.id) : '',
			cantidad: '1',
			precio: textoPrecio(precioBase * (habitual?.factor ?? 1)),
			precioBase
		});
	}

	function agregarLibre() {
		lineas.push({
			clave: ++claves,
			insumo_id: null,
			insumo_codigo: null,
			descripcion: '',
			codigo_proveedor: '',
			unidad: '',
			unidad_base: '',
			presentacion_id: '',
			cantidad: '1',
			precio: '',
			precioBase: 0
		});
	}

	async function guardar(event: SubmitEvent) {
		event.preventDefault();
		if (guardando) return;
		if (!proveedorId) return toast.error('Elegí el proveedor');
		if (!lineas.length) return toast.error('Agregá al menos un renglón');
		guardando = true;
		try {
			const { id } = await guardarOrdenCompra({
				id: inicial?.id,
				proveedor_id: Number(proveedorId),
				fecha,
				fecha_entrega: entrega || undefined,
				moneda,
				responsable_id: Number(responsable) || null,
				condiciones,
				lugar_entrega: lugar,
				deposito_id: depositos.length > 1 ? Number(deposito) || undefined : undefined,
				observaciones,
				lineas: lineas.map((l) => ({
					id: l.id,
					insumo_id: l.insumo_id,
					descripcion: l.descripcion,
					codigo_proveedor: l.codigo_proveedor,
					presentacion_id: Number(l.presentacion_id) || null,
					unidad: l.insumo_id && !l.presentacion_id ? l.unidad_base : l.unidad,
					cantidad: numero(l.cantidad),
					precio_unitario: numero(l.precio)
				}))
			});
			toast.success(inicial ? 'Orden actualizada' : 'Orden de compra creada');
			goto(resolve(`compras/${id}`));
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo guardar la orden'));
		} finally {
			guardando = false;
		}
	}
</script>

<form class="flex flex-col gap-pagina" onsubmit={guardar}>
	<Seccion titulo="Datos de la orden">
		<div class="grid gap-bloque md:grid-cols-4">
			<div class="md:col-span-2">
				<SelectorProveedorCompra
					bind:valor={proveedorId}
					alElegir={(proveedor) => {
						if (proveedor?.condiciones_pago && !condiciones) {
							condiciones = proveedor.condiciones_pago;
						}
						sugeridos = [];
					}}
				/>
			</div>
			<FormFieldWrapper label="Fecha" id="orden-fecha">
				<CampoFecha id="orden-fecha" required bind:value={fecha} />
			</FormFieldWrapper>
			<FormFieldWrapper label="Entrega esperada" id="orden-entrega">
				<CampoFecha id="orden-entrega" bind:value={entrega} />
			</FormFieldWrapper>
			<FormFieldWrapper label="Responsable" id="orden-responsable">
				<select id="orden-responsable" class="select" bind:value={responsable}>
					<option value="">Sin asignar</option>
					{#each empleados as empleado (empleado.id)}
						<option value={String(empleado.id)}>
							{[empleado.nombre, empleado.apellido].filter(Boolean).join(' ')}
						</option>
					{/each}
				</select>
			</FormFieldWrapper>
			<FormFieldWrapper label="Moneda" id="orden-moneda">
				<select id="orden-moneda" class="select" bind:value={moneda}>
					{#each MONEDAS as opcion (opcion)}
						<option value={opcion}>{NOMBRE_MONEDA[opcion]}</option>
					{/each}
				</select>
			</FormFieldWrapper>
			<FormFieldWrapper label="Condiciones de pago" id="orden-condiciones">
				<input
					id="orden-condiciones"
					class="input"
					maxlength="300"
					placeholder="Ej.: 30 días fecha factura"
					bind:value={condiciones}
				/>
			</FormFieldWrapper>
			<FormFieldWrapper label="Lugar de entrega" id="orden-lugar">
				<input
					id="orden-lugar"
					class="input"
					maxlength="300"
					placeholder="Planta, retira el proveedor..."
					bind:value={lugar}
				/>
			</FormFieldWrapper>
			{#if depositos.length > 1}
				<FormFieldWrapper label="Depósito" id="orden-deposito">
					<select id="orden-deposito" class="select" bind:value={deposito}>
						{#each depositos as opcion (opcion.id)}
							<option value={String(opcion.id)}>{opcion.nombre}</option>
						{/each}
					</select>
				</FormFieldWrapper>
			{/if}
		</div>
	</Seccion>

	<Seccion titulo="Renglones">
		<div class="flex flex-wrap items-end gap-grupo">
			<div class="min-w-64 flex-1">
				<SearchSelect
					id="orden-insumo"
					label="Agregar insumo"
					placeholder={proveedorId
						? 'Buscar por código o nombre (primero los de este proveedor)...'
						: 'Buscar por código o nombre...'}
					options={opcionesInsumo}
					field={{ value: () => elegido, set: agregarInsumo }}
					onSearch={buscarInsumos}
				/>
			</div>
			<button type="button" class="btn btn-sm" onclick={agregarLibre}>
				<Icono nombre="mas_simple" /> Servicio o artículo libre
			</button>
		</div>

		{#if lineas.length}
			<div class="overflow-x-auto">
				<table class="table table-sm">
					<thead>
						<tr>
							<th class="min-w-28">Cód. proveedor</th>
							<th class="min-w-64">Descripción</th>
							<th class="min-w-24 text-right">Cantidad</th>
							<th class="min-w-32">Unidad</th>
							{#if veImportes}
								<th class="min-w-36 text-right">Precio unit.</th>
								<th class="w-36 text-right">Importe</th>
							{/if}
							<th class="w-10"></th>
						</tr>
					</thead>
					<tbody>
						{#each lineas as linea, i (linea.clave)}
							{@const suyas = opcionesPresentacion(linea)}
							<tr>
								<td>
									<input
										class="input w-full font-mono input-sm"
										aria-label="Código del proveedor"
										maxlength="60"
										bind:value={linea.codigo_proveedor}
									/>
								</td>
								<td>
									<input
										class="input w-full input-sm"
										aria-label="Descripción"
										maxlength="300"
										required
										placeholder="Ej.: corte láser de 20 piezas según plano"
										bind:value={linea.descripcion}
									/>
									{#if linea.insumo_codigo}
										<p class="secundario mt-1 font-mono">Insumo {linea.insumo_codigo}</p>
									{/if}
								</td>
								<td>
									<input
										class="numero input w-full input-sm"
										aria-label="Cantidad"
										inputmode="decimal"
										required
										bind:value={linea.cantidad}
									/>
								</td>
								<td>
									{#if suyas.length}
										<select
											class="select w-full select-sm"
											aria-label="Presentación"
											value={linea.presentacion_id}
											onchange={(event) => cambiarPresentacion(linea, event.currentTarget.value)}
										>
											<option value="">{linea.unidad_base}</option>
											{#each suyas as opcion (opcion.id)}
												<option value={String(opcion.id)}>{opcion.nombre}</option>
											{/each}
										</select>
										{#if linea.presentacion_id}
											<p class="secundario mt-1 whitespace-nowrap tabular-nums">
												{textoEquivalencia(
													numero(linea.cantidad),
													factorDe(linea),
													linea.unidad_base
												)}
											</p>
										{/if}
									{:else}
										<input
											class="input w-full input-sm"
											aria-label="Unidad"
											maxlength="20"
											disabled={!!linea.insumo_id}
											bind:value={linea.unidad}
										/>
									{/if}
								</td>
								{#if veImportes}
									<td>
										<input
											class="numero input w-full input-sm"
											aria-label="Precio unitario"
											inputmode="decimal"
											placeholder="0"
											value={linea.precio}
											oninput={(event) => cambiarPrecio(linea, event.currentTarget.value)}
										/>
									</td>
									<td class="numero">{formatearMoneda(importe(linea), moneda)}</td>
								{/if}
								<td>
									<button
										type="button"
										class="btn btn-square btn-ghost btn-xs"
										aria-label="Quitar renglón"
										onclick={() => lineas.splice(i, 1)}
									>
										<Icono nombre="cerrar" />
									</button>
								</td>
							</tr>
						{/each}
					</tbody>
					{#if veImportes}
						<tfoot>
							<tr>
								<th colspan="5" class="text-right">Total</th>
								<th class="numero">{formatearMoneda(total, moneda)}</th>
								<th></th>
							</tr>
						</tfoot>
					{/if}
				</table>
			</div>
		{:else}
			<p class="text-sm text-suave">
				Buscá un insumo o agregá un servicio (corte láser, tornería, etc.) como renglón libre.
			</p>
		{/if}
	</Seccion>

	<Seccion titulo="Observaciones">
		<textarea
			class="textarea w-full"
			rows="3"
			maxlength="1000"
			placeholder="Se imprimen en la orden que recibe el proveedor"
			bind:value={observaciones}></textarea>
	</Seccion>

	<div class="flex justify-end gap-grupo">
		<a
			class="btn btn-ghost btn-sm"
			href={inicial ? resolve(`compras/${inicial.id}`) : resolve('compras')}
		>
			Cancelar
		</a>
		<button class="btn btn-primary btn-sm" disabled={guardando}>
			{#if guardando}
				<span class="loading loading-xs loading-spinner"></span>
			{/if}
			{inicial ? 'Guardar cambios' : 'Crear orden'}
		</button>
	</div>
</form>
