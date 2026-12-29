<script lang="ts">
	import { intentar } from '#lib/ui/acciones.ts';
	import { mensajeError } from '#lib/utils/errores.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Can, EncabezadoDetalle, PageLayout } from '#lib/ui/index.ts';
	import { importarInsumos } from '#lib/modulos/insumos/insumos.remote.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { formatearDosDecimales, formatearMoneda } from '#lib/utils/precios.ts';

	type ImportacionFila = {
		codigo: string;
		nombre: string;
		marca?: string;
		variante?: string;
		tipo: string;
		unidad: string;
		costo_unitario: number;
		flete_porcentaje?: number;
		categoria?: string;
		proveedor?: string;
		observaciones?: string;
		activo?: boolean;
	};

	let archivo = $state<File | undefined>();
	let importando = $state(false);
	let filas = $state<ImportacionFila[]>([]);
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
			const respuesta = await fetch('/insumos/importar', { method: 'POST', body: formData });
			const resultado = (await respuesta.json()) as {
				error?: string;
				message?: string;
				errores?: string[];
				filas?: ImportacionFila[];
				cantidad?: number;
			};
			if (!respuesta.ok)
				throw new Error(
					[resultado.error ?? resultado.message, ...(resultado.errores ?? [])]
						.filter(Boolean)
						.join('. ')
				);
			filas = resultado.filas ?? [];
			toast.success(`${resultado.cantidad ?? 0} filas listas para importar`);
		} catch (error) {
			errores = [mensajeError(error, 'No se pudo analizar el archivo')];
		} finally {
			importando = false;
		}
	}

	async function confirmarImportacion() {
		await intentar({ error: () => 'No se pudo importar el listado' }, async () => {
			const resultado = await importarInsumos(filas);
			toast.success(`${resultado.cantidad} insumos importados`);
			goto(resolve('insumos'));
		});
	}
</script>

<PageLayout>
	<EncabezadoDetalle titulo="Importar insumos" volver={{ href: '/insumos', etiqueta: 'Insumos' }} />
	<Can modulo="insumos" accion="create">
		<div class="card">
			<div class="card-body gap-4">
				<p class="text-sm text-suave">
					Columnas requeridas: código, descripción, tipo, unidad y costo unitario. Marca, variante,
					categoría, proveedor y flete (%) son opcionales. El costo va sin flete: se suma al
					importar. Si falta la columna de flete o la de activo, los insumos existentes conservan lo
					que tenían. Usá códigos o nombres; no necesitás conocer IDs.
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
									<th>Código</th><th>Descripción</th><th>Marca</th><th>Variante</th><th>
										Tipo
									</th><th>Unidad</th><th> Costo base </th><th>Flete</th><th>Costo final</th><th>
										Categoría
									</th><th>Proveedor</th>
								</tr>
							</thead>
							<tbody>
								{#each filas.slice(0, 10) as fila (fila.codigo)}
									<tr>
										<td>{fila.codigo}</td><td>{fila.nombre}</td><td>{fila.marca || '-'}</td><td>
											{fila.variante || '-'}
										</td><td>{fila.tipo}</td><td>
											{fila.unidad}
										</td><td>{formatearMoneda(fila.costo_unitario)}</td><td>
											{fila.flete_porcentaje === undefined
												? '-'
												: `${formatearDosDecimales(fila.flete_porcentaje)}%`}
										</td><td>
											{fila.flete_porcentaje === undefined
												? '-'
												: formatearMoneda(fila.costo_unitario * (1 + fila.flete_porcentaje / 100))}
										</td><td>{fila.categoria || '-'}</td><td>{fila.proveedor || '-'}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<div class="flex items-center justify-between gap-3">
						<span class="text-sm">{filas.length} filas válidas. Se muestran las primeras 10.</span>
						<button class="btn btn-primary btn-sm" onclick={confirmarImportacion}>
							Confirmar importación
						</button>
					</div>
				{/if}
			</div>
		</div>
	</Can>
</PageLayout>
