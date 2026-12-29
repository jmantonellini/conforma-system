<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { ImportarExcel } from '#lib/ui/index.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { importarContactos } from '#lib/modulos/contactos/contactos.remote.ts';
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

	async function confirmar(filas: FilaContacto[]) {
		const resultado = await importarContactos(filas);
		toast.success(`${resultado.cantidad} contactos importados`);
		goto(resolve('contactos'));
	}
</script>

<ImportarExcel modulo="contactos" etiqueta="Contactos" listos="contactos listos" {confirmar}>
	{#snippet ayuda()}
		Columna requerida: razón social. También podés incluir nombre, apellido, CUIT, email, teléfono,
		rol, distribuidor, compensación, comisión, saldo y datos de proveedor.
	{/snippet}
	{#snippet cabecera()}
		<th>Razón social</th><th>Nombre</th><th>Apellido</th><th>CUIT</th><th>Rol</th><th>
			Distribuidor
		</th><th>Saldo</th>
	{/snippet}
	{#snippet celdas(fila: FilaContacto)}
		<td>{fila.razon_social}</td><td>{fila.nombre || '-'}</td><td>
			{fila.apellido || '-'}
		</td><td>{fila.cuit || '-'}</td><td>{fila.rol}</td><td>
			{fila.es_distribuidor ? 'Sí' : 'No'}
		</td><td>{formatearMoneda(fila.saldo_disponible)}</td>
	{/snippet}
</ImportarExcel>
