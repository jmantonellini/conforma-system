<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { FormFieldWrapper, Modal, Seccion } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { can } from '#lib/utils/permissions.ts';
	import { getEmpleadosOpciones } from '#lib/modulos/configuracion/empleados.remote.ts';
	import { getDepositos, getStockPorDeposito, transferirInsumo } from '../depositos.remote';

	let { insumoId, unidad }: { insumoId: number; unidad: string } = $props();

	const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
	const depositos = $derived(await getDepositos());
	const saldos = $derived(await getStockPorDeposito(insumoId));
	const filas = $derived(
		depositos
			.map((deposito) => ({
				...deposito,
				stock: saldos.find((saldo) => saldo.deposito_id === deposito.id)?.stock ?? 0
			}))
			.filter((fila) => fila.activo || fila.stock !== 0)
	);
	const activos = $derived(depositos.filter((deposito) => deposito.activo));
	const puedeTransferir = $derived(can(page.data.user, page.data.permisos, 'insumos', 'edit'));

	let abierto = $state(false);
	let guardando = $state(false);
	let origen = $state('');
	let destino = $state('');
	let cantidad = $state<number | null>(null);
	let empleado = $state('');
	let motivo = $state('');
	const empleados = $derived(abierto ? await getEmpleadosOpciones() : []);
	const disponible = $derived(filas.find((fila) => String(fila.id) === origen)?.stock ?? 0);

	function abrir() {
		const conStock = filas.find((fila) => fila.activo && fila.stock > 0);
		origen = conStock ? String(conStock.id) : '';
		destino = String(activos.find((deposito) => String(deposito.id) !== origen)?.id ?? '');
		cantidad = null;
		empleado = page.data.user?.empleado_id ? String(page.data.user.empleado_id) : '';
		motivo = '';
		abierto = true;
	}

	async function transferir(evento: SubmitEvent) {
		evento.preventDefault();
		if (guardando || !origen || !destino || !cantidad || !empleado) return;
		guardando = true;
		try {
			await transferirInsumo({
				insumo_id: insumoId,
				origen_id: Number(origen),
				destino_id: Number(destino),
				cantidad,
				empleado_id: Number(empleado),
				motivo: motivo.trim() || undefined
			});
			await refreshAll();
			abierto = false;
			toast.success('Transferencia registrada');
		} catch (error) {
			toast.error(mensajeError(error, 'No se pudo registrar la transferencia'));
		} finally {
			guardando = false;
		}
	}
</script>

{#if activos.length > 1}
	<Seccion titulo="Stock por depósito">
		{#snippet acciones()}
			{#if puedeTransferir}
				<button class="btn btn-outline btn-sm" onclick={abrir}>Transferir</button>
			{/if}
		{/snippet}
		<ul class="-my-1 divide-y divide-base-300">
			{#each filas as fila (fila.id)}
				<li class="flex items-center justify-between gap-3 py-2 text-sm">
					<span class="min-w-0 truncate">
						{fila.nombre}
						{#if !fila.activo}<span class="secundario">· inactivo</span>{/if}
					</span>
					<span class={['shrink-0 tabular-nums', fila.stock <= 0 && 'text-error']}>
						{formato.format(fila.stock)}
						{unidad}
					</span>
				</li>
			{/each}
		</ul>
	</Seccion>

	<Modal
		bind:open={abierto}
		titulo="Transferir entre depósitos"
		accion={{
			etiqueta: 'Transferir',
			form: 'transferencia-form',
			pendiente: guardando,
			deshabilitada: !origen || !destino || origen === destino || !cantidad || !empleado
		}}
	>
		<form id="transferencia-form" class="modal-cuerpo" onsubmit={transferir}>
			<div class="grid gap-bloque sm:grid-cols-2">
				<FormFieldWrapper
					id="transferencia-origen"
					label="Desde"
					ayuda={origen ? `Disponible: ${formato.format(disponible)} ${unidad}` : undefined}
				>
					<select id="transferencia-origen" class="select w-full" bind:value={origen}>
						<option value="">Elegir...</option>
						{#each activos as deposito (deposito.id)}
							<option value={String(deposito.id)}>{deposito.nombre}</option>
						{/each}
					</select>
				</FormFieldWrapper>
				<FormFieldWrapper id="transferencia-destino" label="Hacia">
					<select id="transferencia-destino" class="select w-full" bind:value={destino}>
						<option value="">Elegir...</option>
						{#each activos as deposito (deposito.id)}
							<option value={String(deposito.id)} disabled={String(deposito.id) === origen}>
								{deposito.nombre}
							</option>
						{/each}
					</select>
				</FormFieldWrapper>
				<FormFieldWrapper id="transferencia-cantidad" label="Cantidad ({unidad})">
					<input
						id="transferencia-cantidad"
						class="input w-full"
						type="number"
						min="0"
						step="any"
						bind:value={cantidad}
					/>
				</FormFieldWrapper>
				<FormFieldWrapper id="transferencia-empleado" label="Quién la hace">
					<select id="transferencia-empleado" class="select w-full" bind:value={empleado}>
						<option value="">Elegir...</option>
						{#each empleados as opcion (opcion.id)}
							<option value={String(opcion.id)}>
								{[opcion.nombre, opcion.apellido].filter(Boolean).join(' ')}
							</option>
						{/each}
					</select>
				</FormFieldWrapper>
			</div>
			<FormFieldWrapper id="transferencia-motivo" label="Motivo">
				<input
					id="transferencia-motivo"
					class="input w-full"
					maxlength="500"
					placeholder="Transferencia entre depósitos"
					bind:value={motivo}
				/>
			</FormFieldWrapper>
		</form>
	</Modal>
{/if}
