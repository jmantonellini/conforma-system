<script lang="ts">
	import { FormTexto } from '#lib/ui/index.ts';
	import type {
		actualizarContacto,
		crearContacto
	} from '#lib/modulos/contactos/contactos.remote.ts';

	const CAMPOS = [
		['codigo', 'Código de proveedor', 'text'],
		['contacto_nombre', 'Contacto de compras', 'text'],
		['contacto_email', 'Email de compras', 'email'],
		['contacto_telefono', 'Teléfono de compras', 'text'],
		['condiciones_pago', 'Condiciones de pago', 'text']
	] as const;

	let {
		campos,
		inicial,
		disabled = false
	}: {
		campos: typeof crearContacto.fields | ReturnType<typeof actualizarContacto.for>['fields'];
		inicial?: Partial<Record<(typeof CAMPOS)[number][0], string | null>> | null;
		disabled?: boolean;
	} = $props();
</script>

{#each CAMPOS as [id, label, tipo] (id)}
	<FormTexto {id} {label} {disabled} campo={campos[id].as(tipo, inicial?.[id] || '')} />
{/each}
