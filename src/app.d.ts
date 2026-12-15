import type { HTMLAttributes } from 'svelte/elements';

declare global {
	namespace App {
		interface Locals {
			inquilino?: import('#lib/server/inquilino.ts').Inquilino;
		}
	}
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
