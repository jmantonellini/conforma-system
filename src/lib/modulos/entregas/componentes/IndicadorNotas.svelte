<script lang="ts">
	import { Icono } from '#lib/ui/index.ts';

	let { notas }: { notas: string | null } = $props();
</script>

{#if notas}
	<span class="badge gap-junto badge-soft badge-sm badge-warning" title={notas}>
		<Icono nombre="mensaje" class="size-3.5" /><span class="text-base-content">Notas</span>
	</span>
{/if}
