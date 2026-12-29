<script lang="ts">
	import { page } from '$app/state';
	import { crearOrdenFabricacion } from '#lib/modulos/fabricacion/fabricacion.remote.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { getProductosOpciones } from '#lib/modulos/productos/productos.remote.ts';
	import { getLineasPedidoSinOrden } from '#lib/modulos/pedidos/pedidos.remote.ts';
	import {
		PageLayout,
		FormErrors,
		FormFieldWrapper,
		FormActions,
		SearchSelect
	} from '#lib/ui/index.ts';
	import { fechaInput } from '#lib/utils/fechas.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';

	const origenStock = $derived(page.url.searchParams.get('origen') === 'stock');
	const form = $derived(crearOrdenFabricacion.for(origenStock ? 'stock' : 'pedido'));
	const empleados = $derived(await getEmpleadosOpciones());
	const lineasPendientes = $derived(await getLineasPedidoSinOrden({ limit: 100 }));
	let busquedaProducto = $state('');
	let productoId = $state('');
	let nombreProducto = $state('');
	const productos = $derived(
		origenStock ? await getProductosOpciones({ search: busquedaProducto || undefined }) : []
	);

	async function buscarProducto(termino: string) {
		busquedaProducto = termino;
		await getProductosOpciones({ search: termino || undefined });
	}

	function elegirProducto(valor: string) {
		productoId = valor;
		nombreProducto = productos.find((item) => String(item.id) === valor)?.nombre ?? '';
	}

	const lineaUrl = $derived(page.url.searchParams.get('linea') ?? '');
	const bloqueado = $derived(
		!!lineaUrl && lineasPendientes.some((lp) => String(lp.id) === lineaUrl)
	);
	const lineaId = $derived(
		bloqueado ? lineaUrl : String(form.fields.linea_pedido_id.value() ?? '')
	);
	const lineaSeleccionada = $derived(
		lineaId ? lineasPendientes.find((lp) => String(lp.id) === lineaId) : undefined
	);
	const delMismoPedido = $derived(
		lineaSeleccionada
			? (
					await getLineasPedidoSinOrden({ pedido_id: lineaSeleccionada.pedido_id, limit: 100 })
				).filter((lp) => lp.id !== lineaSeleccionada.id)
			: []
	);
	let desmarcadas = $state<Record<number, boolean>>({});
	const adicionales = $derived(
		delMismoPedido.filter((lp) => !desmarcadas[lp.id]).map((lp) => String(lp.id))
	);
	const multiple = $derived(adicionales.length > 0);
	const cantidadSugerida = $derived(
		lineaSeleccionada
			? [lineaSeleccionada, ...delMismoPedido.filter((lp) => adicionales.includes(String(lp.id)))]
					.map((lp) => Number(lp.cantidad))
					.reduce((total, cantidad) => total + cantidad, 0)
			: undefined
	);
	const nombreSugerido = $derived(
		lineaSeleccionada
			? multiple
				? `${lineaSeleccionada.pedido_numero} · ${adicionales.length + 1} productos`
				: lineaSeleccionada.producto_nombre || lineaSeleccionada.descripcion || ''
			: origenStock && nombreProducto
				? nombreProducto
				: undefined
	);
	const nombreLinea = (lp: (typeof lineasPendientes)[number]) =>
		lp.producto_nombre || lp.descripcion || 'Personalizado';
</script>

<PageLayout>
	<form
		{...form.enhance(async (form) => {
			try {
				if (await form.submit()) {
					form.element.reset();
					goto(resolve(origenStock ? 'stock' : 'fabricacion'));
					toast.success('Orden creada!');
				}
			} catch (error) {
				console.log(error);
				toast.error('Error del servidor');
			}
		})}
		class="space-y-6"
	>
		<input {...form.fields.origen.as('hidden', origenStock ? 'stock' : 'pedido')} />
		<div class="card">
			<div class="card-body">
				<h3 class="card-title">Qué se fabrica</h3>
				<div class="grid gap-4 lg:grid-cols-3">
					{#if origenStock}
						<div class="lg:col-span-2">
							<input {...form.fields.producto_id.as('hidden', productoId)} />
							<SearchSelect
								label="Producto para stock"
								id="producto_id"
								placeholder="Buscar por código o nombre..."
								required
								field={{ value: () => productoId, set: elegirProducto }}
								options={productos.map((producto) => ({
									value: String(producto.id),
									label: `${producto.codigo} — ${producto.nombre}`
								}))}
								onSearch={buscarProducto}
							/>
						</div>
					{:else}
						<FormFieldWrapper
							class="lg:col-span-2"
							id="linea_pedido_id"
							label="Línea de pedido"
							required
						>
							{#if bloqueado}
								<input {...form.fields.linea_pedido_id.as('hidden', lineaUrl)} />
								<input
									type="text"
									class="input bg-base-300"
									value="{lineaSeleccionada?.pedido_numero} — {lineaSeleccionada
										? nombreLinea(lineaSeleccionada)
										: ''} ({lineaSeleccionada?.cantidad}u)"
									disabled
								/>
							{:else}
								<select {...form.fields.linea_pedido_id.as('select')} class="select" required>
									<option value="">Seleccionar...</option>
									{#each lineasPendientes as lp (lp.id)}
										<option value={String(lp.id)}>
											{lp.pedido_numero} — {nombreLinea(lp)} ({lp.cantidad}u)
										</option>
									{/each}
								</select>
							{/if}
						</FormFieldWrapper>
					{/if}

					<FormFieldWrapper id="cantidad_total" label="Cantidad total" required>
						<input
							class="input {lineaSeleccionada ? 'bg-base-300' : ''}"
							{...form.fields.cantidad_total.as('number')}
							value={cantidadSugerida ?? ''}
							readonly={!!lineaSeleccionada}
							title={lineaSeleccionada ? 'Cantidad fijada por el pedido' : ''}
						/>
					</FormFieldWrapper>

					{#if !origenStock && delMismoPedido.length}
						<fieldset class="campo lg:col-span-3">
							<legend class="mb-1.5 text-sm font-medium text-fuerte">
								Incluir otras líneas de {lineaSeleccionada?.pedido_numero}
							</legend>
							<ul class="divide-y divide-base-300 rounded-field border border-base-300">
								{#each delMismoPedido as lp (lp.id)}
									<li>
										<label class="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
											<input
												class="checkbox checkbox-sm"
												{...form.fields.lineas_adicionales.as('checkbox', String(lp.id))}
												checked={!desmarcadas[lp.id]}
												onchange={(event) => (desmarcadas[lp.id] = !event.currentTarget.checked)}
											/>
											<span class="flex-1">{nombreLinea(lp)}</span>
											<span class="numero text-suave">{lp.cantidad} u.</span>
										</label>
									</li>
								{/each}
							</ul>
							<p class="text-xs text-suave">
								Se imprime una sola OF con todos los productos marcados. Cada unidad queda ligada a
								su línea, con sus medidas y su receta.
							</p>
						</fieldset>
					{/if}

					<FormFieldWrapper
						class="lg:col-span-3"
						id="nombre_trabajo"
						label="Nombre del trabajo"
						required
					>
						<input
							class="input"
							{...form.fields.nombre_trabajo.as('text')}
							value={nombreSugerido}
						/>
					</FormFieldWrapper>
				</div>
			</div>
		</div>

		<div class="card">
			<div class="card-body">
				<h3 class="card-title">Planificación</h3>
				<div class="grid gap-4 lg:grid-cols-3">
					<FormFieldWrapper id="prioridad" label="Prioridad">
						<select {...form.fields.prioridad.as('select', '0')} class="select">
							<option value="0">Normal</option>
							<option value="1">Urgente</option>
							<option value="2">Crítica</option>
						</select>
					</FormFieldWrapper>

					<FormFieldWrapper id="asignado_a" label="Asignar a">
						<select {...form.fields.asignado_a.as('select')} class="select">
							<option value="">Sin asignar</option>
							{#each empleados as emp (emp.id)}
								<option value={String(emp.id)}>{emp.nombre} {emp.apellido}</option>
							{/each}
						</select>
					</FormFieldWrapper>

					<FormFieldWrapper id="fecha_fin_estimada" label="Fecha estimada de finalización">
						<input
							class="input"
							{...form.fields.fecha_fin_estimada.as('date')}
							min={fechaInput()}
						/>
					</FormFieldWrapper>

					<label class="label items-start gap-3 text-base-content lg:col-span-3">
						<input class="checkbox mt-0.5" {...form.fields.numerar.as('checkbox')} />
						<span>
							<span class="font-medium">Lleva número grabado</span>
							<span class="block text-sm whitespace-normal text-suave">
								Cada unidad recibe el siguiente número de la numeración de la empresa.
							</span>
						</span>
					</label>

					<FormFieldWrapper class="lg:col-span-3" id="observaciones" label="Observaciones">
						<textarea
							class="textarea w-full resize-none"
							rows="3"
							{...form.fields.observaciones.as('text')}></textarea>
					</FormFieldWrapper>
				</div>
			</div>
		</div>

		<FormErrors {form} />
		<FormActions
			cancelHref={origenStock ? resolve('stock') : resolve('fabricacion')}
			pending={!!form.pending}
			submitText="Crear Orden"
		/>
	</form>
</PageLayout>
