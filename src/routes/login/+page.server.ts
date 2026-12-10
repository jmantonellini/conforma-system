import type { PageServerLoad } from './$types';

export const load = (({ locals }) => ({
	empresaHost: locals.inquilino?.tipo === 'empresa' ? locals.inquilino.empresa.razon_social : null
})) satisfies PageServerLoad;
