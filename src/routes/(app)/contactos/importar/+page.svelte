<script lang="ts">
	import { mensajeError } from '#lib/utils/errores.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Can, EncabezadoDetalle, PageLayout } from '#lib/ui/index.ts';
	import { importarContactos } from '#lib/modulos/contactos/contactos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { formatearMoneda } from '#lib/utils/precios.ts';

	type FilaContacto = {
		razon_social: string;
		nombre?: string;
		apellido?: string;
		cuit?: string;
		email?: string;
		telefono?: string;
		rol: 'ninguno' | 'cliente' | 'proveedor';
		es_distribuidor: boolean;
		porcentaje_compensacion: number;
		saldo_disponible: number;
	};

	let archivo = $state<File | undefined>();
	let importando = $state(false);
	let filas = $state<FilaContacto[]>([]);
	let errores = $state<string[]>([]);

	async function analizarExcel() {
		if (!archivo) {
			toast.error('Seleccioná un archivo Excel');
			return;
		}
		importando = true;
		filas = [];
		errores = [];
		try {
			const formData = new FormData();
			formData.set('archivo', archivo);
			const respuesta = await fetch('/contactos/importar', { method: 'POST', body: formData });
			const resultado = (await respuesta.json()) as {
				error?: string;
				message?: string;
				errores?: string[];
				filas?: FilaContacto[];
				cantidad?: number;
			};
			if (!respuesta.ok)
				throw new Error(
					[resultado.error ?? resultado.message, ...(resultado.errores ?? [])]
						.filter(Boolean)
						.join('. ')
				);
			filas = resultado.filas ?? [];
			toast.success(`${resultado.cantidad ?? 0} contactos listos para importar`);
		} catch (error) {
			errores = [mensajeError(error, 'No se pudo analizar el archivo')];
		} finally {
			importando = false;
		}
	}

	async function confirmarImportacion() {
		importando = true;
		errores = [];
		try {
			const resultado = await importarContactos(filas);
			toast.success(`${resultado.cantidad} contactos importados`);
			goto(resolve('contactos'));
		} catch (error) {
			const mensaje = mensajeError(error, 'No se pudo importar el listado');
			errores = [mensaje];
			toast.error(mensaje);
		} finally {
			importando = false;
		}
	}
</script>

<PageLayout>
	<EncabezadoDetalle
		titulo="Importar contactos"
		volver={{ href: '/contactos', etiqueta: 'Contactos' }}
	/>
	<Can modulo="contactos" accion="create">
		<div class="card">
			<div class="card-body gap-4">
				<p class="text-sm text-suave">
					Columna requerida: razón social. También podés incluir nombre, apellido, CUIT, email,
					teléfono, rol, distribuidor, compensación, comisión, saldo y datos de proveedor.
				</p>
				<div class="flex flex-wrap items-end gap-3">
					<input
						type="file"
						accept=".xlsx,.xls"
						class="file-input"
						onchange={(event) => (archivo = event.currentTarget.files?.[0])}
					/>
					<button class="btn btn-outline btn-sm" onclick={analizarExcel} disabled={importando}>
						{importando ? 'Analizando...' : 'Analizar Excel'}
					</button>
				</div>
				{#if errores.length}
					<div role="alert" class="alert alert-error">
						<div>
							{#each errores as error (error)}<p>{error}</p>{/each}
						</div>
					</div>
				{/if}
				{#if filas.length}
					<div class="overflow-x-auto">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>Razón social</th><th>Nombre</th><th>Apellido</th><th>CUIT</th><th>Rol</th><th>
										Distribuidor
									</th><th>Saldo</th>
								</tr>
							</thead>
							<tbody>
								{#each filas.slice(0, 10) as fila (fila.cuit || `${fila.razon_social}-${fila.nombre}-${fila.apellido}`)}
									<tr>
										<td>{fila.razon_social}</td><td>{fila.nombre || '-'}</td><td>
											{fila.apellido || '-'}
										</td><td>{fila.cuit || '-'}</td><td>{fila.rol}</td><td>
											{fila.es_distribuidor ? 'Sí' : 'No'}
										</td><td>{formatearMoneda(fila.saldo_disponible)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<div class="flex items-center justify-between gap-3">
						<span class="text-sm">{filas.length} filas válidas. Se muestran las primeras 10.</span>
						<button
							class="btn btn-primary btn-sm"
							onclick={confirmarImportacion}
							disabled={importando}
						>
							{importando ? 'Importando...' : 'Confirmar importación'}
						</button>
					</div>
				{/if}
			</div>
		</div>
	</Can>
</PageLayout>
