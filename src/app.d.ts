import type { HTMLAttributes } from 'svelte/elements';

declare global {
	namespace App {}
}

declare module 'svelte/elements' {
	interface SvelteHTMLElements {
		'calendar-date': HTMLAttributes<HTMLElement> & {
			value?: string;
			min?: string;
			max?: string;
			locale?: string;
			'first-day-of-week'?: string;
		};
		'calendar-month': HTMLAttributes<HTMLElement>;
	}
}

export {};
