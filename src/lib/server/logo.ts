import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import logoIncluido from '#lib/assets/Logo.png';
import { eliminarObjeto, guardarObjeto, leerObjeto } from '#lib/server/almacenamiento.ts';
import { nuevaClave } from '#lib/server/archivos.ts';
import { actualizarEmpresa, obtenerEmpresa } from '#lib/server/empresa.ts';

const LOGO_INCLUIDO = 'incluido/conforma.png';
const LADO_LOGO = 1000;

async function leerIncluido() {
	const ruta = logoIncluido.replace(/^\//, '');
	const candidatos = [
		path.resolve('build/client', ruta),
		path.resolve('.svelte-kit/output/client', ruta),
		path.resolve('src/lib/assets/Logo.png')
	];
	for (const candidato of candidatos) {
		const contenido = await readFile(candidato).catch(() => null);
		if (contenido) return contenido;
	}
	throw new Error('No se encontró el logo incluido');
}

export const leerLogo = (clave: string) =>
	clave === LOGO_INCLUIDO ? leerIncluido() : leerObjeto(clave);

async function eliminarLogo(clave: string | null | undefined) {
	if (clave && clave !== LOGO_INCLUIDO) await eliminarObjeto(clave).catch(() => {});
}

export async function guardarLogo(original: Buffer) {
	const empresa = await obtenerEmpresa();
	const contenido = await sharp(original)
		.rotate()
		.resize(LADO_LOGO, LADO_LOGO, { fit: 'inside', withoutEnlargement: true })
		.png()
		.toBuffer();
	const clave = nuevaClave('empresa', empresa.id, 'png');
	await guardarObjeto(clave, contenido, 'image/png');
	await actualizarEmpresa({ logo_key: clave });
	await eliminarLogo(empresa.logo_key);
}

export async function quitarLogo() {
	const empresa = await obtenerEmpresa();
	await actualizarEmpresa({ logo_key: null });
	await eliminarLogo(empresa.logo_key);
}
