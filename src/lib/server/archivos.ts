import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import sharp from 'sharp';
import {
	enlaceTemporal,
	eliminarObjeto,
	guardarObjeto,
	leerObjeto
} from '#lib/server/almacenamiento.ts';
import {
	claveArchivo,
	claveMiniatura,
	disposicion,
	type EntidadArchivo
} from '#lib/server/archivos-claves.ts';
import { contextoActual } from '#lib/server/db/contexto.ts';

const LADO_MINIATURA = 480;

export function nuevaClave(entidad: EntidadArchivo, id: number, extension: string) {
	const contexto = contextoActual();
	if (contexto.tipo !== 'empresa') throw new Error('Los archivos necesitan una empresa');
	return claveArchivo({
		empresaId: contexto.empresaId,
		entidad,
		id,
		uuid: randomUUID(),
		extension
	});
}

export const achicarFoto = (contenido: Buffer, lado: number, calidad: number) =>
	sharp(contenido)
		.rotate()
		.resize(lado, lado, { fit: 'inside', withoutEnlargement: true })
		.webp({ quality: calidad })
		.toBuffer();

const enCurso = new Map<string, Promise<void>>();

export function guardarMiniatura(clave: string, original?: Buffer) {
	const pendiente = enCurso.get(clave);
	if (pendiente) return pendiente;
	const tarea = (async () => {
		const contenido = original ?? (await leerObjeto(clave));
		await guardarObjeto(
			claveMiniatura(clave),
			await achicarFoto(contenido, LADO_MINIATURA, 75),
			'image/webp',
			{ reemplazar: true }
		);
	})().finally(() => enCurso.delete(clave));
	enCurso.set(clave, tarea);
	return tarea;
}

export async function eliminarConMiniatura(clave: string) {
	await Promise.all([eliminarObjeto(clave), eliminarObjeto(claveMiniatura(clave))]);
}

export async function responderArchivo({
	clave,
	tipo,
	nombre,
	cache = 'private, max-age=3600'
}: {
	clave: string;
	tipo: string;
	nombre: string;
	cache?: string;
}) {
	const enlace = await enlaceTemporal(clave, { tipo, disposicion: disposicion(nombre) });
	if (enlace) {
		return new Response(null, {
			status: 302,
			headers: { Location: enlace, 'Cache-Control': cache, 'Referrer-Policy': 'no-referrer' }
		});
	}
	const contenido = await leerObjeto(clave).catch(() => error(404, 'Archivo no encontrado'));
	return new Response(new Uint8Array(contenido), {
		headers: {
			'Content-Type': tipo,
			'Content-Disposition': disposicion(nombre),
			'Cache-Control': cache,
			'X-Content-Type-Options': 'nosniff'
		}
	});
}
