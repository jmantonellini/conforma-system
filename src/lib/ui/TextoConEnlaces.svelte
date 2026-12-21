<script lang="ts">
	import { abreviarEnlace, separarEnlaces } from '#lib/utils/enlaces.ts';

	let { texto, class: clase }: { texto: string; class?: string } = $props();
</script>

<p class={['wrap-anywhere whitespace-pre-line', clase]}>
	{#each separarEnlaces(texto) as parte, i (i)}{#if parte.url}<a
				class="link link-primary"
				href={parte.url}
				title={parte.url}
				target="_blank"
				rel="noopener noreferrer external"
			>
				{abreviarEnlace(parte.texto)}
			</a>{:else}{parte.texto}{/if}{/each}
</p>
