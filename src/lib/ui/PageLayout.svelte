<script lang="ts">
	let { children } = $props();
</script>

<main class="entrada-pagina mx-auto flex w-full max-w-7xl flex-col gap-pagina p-pagina">
	{@render children()}
</main>
