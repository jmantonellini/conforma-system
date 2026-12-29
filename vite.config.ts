import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { sentrySvelteKit } from '@sentry/sveltekit/vite';
import { variablesDePrueba } from './tests/base-de-prueba.ts';

const pruebaConBase = Boolean(process.env.VITEST && process.env.TEST_DATABASE_URL);
if (pruebaConBase) Object.assign(process.env, variablesDePrueba());

const subirSourcemaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

export default defineConfig({
	cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
	plugins: [
		sentrySvelteKit({
			adapter: 'node',
			autoInstrument: false,
			autoUploadSourceMaps: subirSourcemaps,
			sourcemaps: { disable: !subirSourcemaps },
			org: process.env.SENTRY_ORG,
			project: process.env.SENTRY_PROJECT,
			authToken: process.env.SENTRY_AUTH_TOKEN,
			release: { name: process.env.SENTRY_RELEASE },
			telemetry: false
		}),
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				experimental: { async: true },
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			serviceWorker: { register: false },
			outDir: pruebaConBase ? '.svelte-kit/pruebas' : '.svelte-kit',
			experimental: { remoteFunctions: true }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.db.test.ts']
				}
			},

			...(pruebaConBase
				? [
						{
							extends: './vite.config.ts' as const,
							test: {
								name: 'db',
								environment: 'node' as const,
								include: ['src/**/*.db.test.ts']
							}
						}
					]
				: [])
		]
	}
});
