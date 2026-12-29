<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import { mensajeError } from '#lib/utils/errores.ts';
	import Can from './Can.svelte';
	import EncabezadoDetalle from './EncabezadoDetalle.svelte';
	import PageLayout from './PageLayout.svelte';
	import { toast } from './toast.svelte.ts';

	let {
		modulo,
		etiqueta,
		listos,
		confirmar,
		ayuda,
		cabecera,
		celdas
	}: {
		modulo: 'insumos' | 'contactos';
		etiqueta: string;
		listos: string;
		confirmar: (filas: T[]) => void | Promise<void>;
		ayuda: Snippet;
		cabecera: Snippet;
		celdas: Snippet<[T]>;
	} = $props();

	let archivo = $state<File | undefined>();
	let importando = $state(false);
	let filas = $state<T[]>([]);
	let errores = $state<string[]>([]);

	async function analizar() {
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
			const respuesta = await fetch(`/${modulo}/importar`, { method: 'POST', body: formData });
			const resultado = (await respuesta.json()) as {
				error?: string;
				message?: string;
				errores?: string[];
				filas?: T[];
				cantidad?: number;
			};
			if (!respuesta.ok)
				throw new Error(
					[resultado.error ?? resultado.message, ...(resultado.errores ?? [])]
						.filter(Boolean)
						.join('. ')
				);
			filas = resultado.filas ?? [];
			toast.success(`${resultado.cantidad ?? 0} ${listos} para importar`);
		} catch (error) {
			errores = [mensajeError(error, 'No se pudo analizar el archivo')];
		} finally {
			importando = false;
		}
	}

	async function importar() {
		importando = true;
		errores = [];
		try {
			await confirmar(filas);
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
	<EncabezadoDetalle titulo="Importar {modulo}" volver={{ href: `/${modulo}`, etiqueta }} />
	<Can {modulo} accion="create">
		<div class="card">
			<div class="card-body gap-4">
				<p class="text-sm text-suave">{@render ayuda()}</p>
				<div class="flex flex-wrap items-end gap-3">
					<input
						type="file"
						accept=".xlsx,.xls"
						class="file-input"
						onchange={(event) => (archivo = event.currentTarget.files?.[0])}
					/>
					<button class="btn btn-outline btn-sm" onclick={analizar} disabled={importando}>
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
							<thead><tr>{@render cabecera()}</tr></thead>
							<tbody>
								{#each filas.slice(0, 10) as fila, indice (indice)}
									<tr>{@render celdas(fila)}</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<div class="flex items-center justify-between gap-3">
						<span class="text-sm">{filas.length} filas válidas. Se muestran las primeras 10.</span>
						<button class="btn btn-primary btn-sm" onclick={importar} disabled={importando}>
							{importando ? 'Importando...' : 'Confirmar importación'}
						</button>
					</div>
				{/if}
			</div>
		</div>
	</Can>
</PageLayout>
