<script lang="ts">
	import { resolve } from '$app/paths';

	let { actual }: { actual: 'terceros' | 'propios' } = $props();
</script>

<div role="tablist" class="tabs-box tabs w-fit tabs-sm">
	<a
		role="tab"
		class={['tab', actual === 'terceros' && 'tab-active']}
		aria-selected={actual === 'terceros'}
		href={resolve('/finanzas/cheques')}
	>
		De terceros
	</a>
	<a
		role="tab"
		class={['tab', actual === 'propios' && 'tab-active']}
		aria-selected={actual === 'propios'}
		href={resolve('/finanzas/cheques/propios')}
	>
		Propios
	</a>
</div>
