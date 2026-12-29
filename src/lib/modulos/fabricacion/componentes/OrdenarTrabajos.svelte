<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { EstadoBadge, Icono, Modal } from '#lib/ui/index.ts';
	import { formatearFecha } from '#lib/utils/fechas.ts';
	import { getOrdenesFabricacion } from '#lib/modulos/fabricacion/fabricacion-consultas.remote.ts';
	import { reordenarOrdenes } from '#lib/modulos/fabricacion/fabricacion.remote.ts';
	import { ETIQUETA_PRIORIDAD, PRIORIDAD_FABRICACION } from '#lib/modulos/fabricacion/tipos.ts';

	type Orden = Awaited<ReturnType<typeof getOrdenesFabricacion>>['ordenes'][number];

	const PRIORIDADES: number[] = [
		PRIORIDAD_FABRICACION.CRITICA,
		PRIORIDAD_FABRICACION.URGENTE,
		PRIORIDAD_FABRICACION.NORMAL
	];

	let abierto = $state(false);
	let cargando = $state(false);
	let guardando = $state(false);
	let grupos = $state<Record<number, Orden[]>>({});
	let arrastrada = $state<number | null>(null);
	let destino = $state<{ prioridad: number; indice: number } | null>(null);

	async function abrir() {
		await intentar(
			{
				error: () => 'No se pudieron cargar las órdenes',
				pendiente: (activo) => (cargando = activo)
			},
			async () => {
				const { ordenes } = await getOrdenesFabricacion({ soloActivas: true, limit: 100 });
				grupos = Object.fromEntries(
					PRIORIDADES.map((prioridad) => [
						prioridad,
						ordenes.filter((orden) => (orden.prioridad ?? 0) === prioridad)
					])
				);
				abierto = true;
			}
		);
	}

	function mover(id: number, prioridad: number, indice: number) {
		const origen = PRIORIDADES.find((p) => grupos[p].some((orden) => orden.id === id));
		if (origen === undefined) return;
		const desde = grupos[origen].findIndex((orden) => orden.id === id);
		const [orden] = grupos[origen].splice(desde, 1);
		const hasta = origen === prioridad && desde < indice ? indice - 1 : indice;
		grupos[prioridad].splice(Math.max(0, Math.min(hasta, grupos[prioridad].length)), 0, orden);
	}

	function sobreFila(evento: DragEvent, prioridad: number, indice: number) {
		if (arrastrada === null) return;
		evento.preventDefault();
		const fila = evento.currentTarget as HTMLElement;
		const { top, height } = fila.getBoundingClientRect();
		destino = { prioridad, indice: evento.clientY > top + height / 2 ? indice + 1 : indice };
	}

	function sobreGrupo(evento: DragEvent, prioridad: number) {
		if (arrastrada === null) return;
		if (grupos[prioridad].length && evento.target !== evento.currentTarget) return;
		evento.preventDefault();
		destino = { prioridad, indice: grupos[prioridad].length };
	}

	function soltar(evento: DragEvent) {
		evento.preventDefault();
		if (arrastrada !== null && destino) mover(arrastrada, destino.prioridad, destino.indice);
		terminar();
	}

	function terminar() {
		arrastrada = null;
		destino = null;
	}

	function desplazar(id: number, prioridad: number, indice: number, paso: number) {
		const posicion = PRIORIDADES.indexOf(prioridad);
		const nuevo = indice + paso;
		if (nuevo >= 0 && nuevo < grupos[prioridad].length) {
			mover(id, prioridad, paso > 0 ? nuevo + 1 : nuevo);
			return;
		}
		const vecina = PRIORIDADES[posicion + paso];
		if (vecina === undefined) return;
		mover(id, vecina, paso > 0 ? 0 : grupos[vecina].length);
	}

	async function guardar() {
		await intentar(
			{
				exito: 'Orden de trabajo guardado',
				error: () => 'No se pudo guardar el orden',
				pendiente: (activo) => (guardando = activo)
			},
			async () => {
				await reordenarOrdenes(
					PRIORIDADES.flatMap((prioridad) =>
						grupos[prioridad].map((orden) => ({
							id: orden.id,
							prioridad:
								prioridad as (typeof PRIORIDAD_FABRICACION)[keyof typeof PRIORIDAD_FABRICACION]
						}))
					)
				).updates(getOrdenesFabricacion);
				abierto = false;
			}
		);
	}

	const esPrimera = (prioridad: number, indice: number) =>
		prioridad === PRIORIDADES[0] && indice === 0;
	const esUltima = (prioridad: number, indice: number) =>
		prioridad === PRIORIDADES.at(-1) && indice === grupos[prioridad].length - 1;
</script>

<button class="btn btn-sm" onclick={abrir} disabled={cargando}>
	{#if cargando}
		<span class="loading loading-xs loading-spinner"></span>
	{:else}
		<Icono nombre="lista" />
	{/if}
	Ordenar trabajos
</button>

<Modal
	bind:open={abierto}
	titulo="Ordenar trabajos"
	descripcion="Arrastrá las órdenes para definir qué se hace primero. Al pasar una orden a otro grupo cambia su prioridad."
	ancho="lg"
	accion={{ etiqueta: 'Guardar orden', onclick: guardar, pendiente: guardando }}
>
	<div class="flex flex-col gap-4 px-5 py-3">
		{#each PRIORIDADES as prioridad (prioridad)}
			{@const etiqueta = ETIQUETA_PRIORIDAD[prioridad]}
			<section class="flex flex-col gap-1.5">
				<h4 class="flex items-center gap-2 text-sm font-semibold">
					<EstadoBadge class="badge-sm" estado={etiqueta} />
					<span class="text-tenue">{grupos[prioridad]?.length ?? 0}</span>
				</h4>
				<ol
					class={[
						'flex min-h-12 flex-col gap-1 rounded-box border border-dashed p-1',
						destino?.prioridad === prioridad && !grupos[prioridad].length
							? 'border-primary bg-primary/5'
							: 'border-base-300'
					]}
					ondragover={(evento) => sobreGrupo(evento, prioridad)}
					ondrop={soltar}
				>
					{#each grupos[prioridad] ?? [] as orden, indice (orden.id)}
						<li
							class={[
								'flex cursor-grab items-center gap-3 rounded-field border bg-base-100 px-2 py-1.5 active:cursor-grabbing',
								arrastrada === orden.id ? 'opacity-40' : 'border-base-300',
								destino?.prioridad === prioridad &&
									destino.indice === indice &&
									'border-t-2 border-t-primary',
								destino?.prioridad === prioridad &&
									destino.indice === indice + 1 &&
									indice === grupos[prioridad].length - 1 &&
									'border-b-2 border-b-primary'
							]}
							draggable="true"
							ondragstart={(evento) => {
								arrastrada = orden.id;
								evento.dataTransfer?.setData('text/plain', String(orden.id));
							}}
							ondragend={terminar}
							ondragover={(evento) => sobreFila(evento, prioridad, indice)}
							ondrop={soltar}
						>
							<span class="w-6 text-right text-xs text-tenue tabular-nums">
								{indice + 1}
							</span>
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-medium">
									<span class="font-mono text-xs text-tenue">OF-{orden.id}</span>
									{orden.nombre_trabajo}
								</p>
								<p class="secundario truncate">
									{[
										orden.es_para_stock ? 'Stock' : orden.pedido?.numero,
										orden.cliente_nombre,
										orden.fecha_fin_estimada
											? `Termina ${formatearFecha(orden.fecha_fin_estimada)}`
											: null
									]
										.filter(Boolean)
										.join(' · ')}
								</p>
							</div>
							<EstadoBadge class="badge-sm" estado={orden.estado} />
							<div class="join">
								<button
									type="button"
									class="btn join-item btn-square btn-ghost btn-xs"
									aria-label="Subir"
									disabled={esPrimera(prioridad, indice)}
									onclick={() => desplazar(orden.id, prioridad, indice, -1)}
								>
									<Icono nombre="arriba" />
								</button>
								<button
									type="button"
									class="btn join-item btn-square btn-ghost btn-xs"
									aria-label="Bajar"
									disabled={esUltima(prioridad, indice)}
									onclick={() => desplazar(orden.id, prioridad, indice, 1)}
								>
									<Icono nombre="abajo" />
								</button>
							</div>
						</li>
					{:else}
						<li class="py-2 text-center text-xs text-tenue">
							Sin órdenes. Arrastrá una acá para darle esta prioridad.
						</li>
					{/each}
				</ol>
			</section>
		{/each}
	</div>
</Modal>
