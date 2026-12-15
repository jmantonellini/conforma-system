import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { adjuntos, CATEGORIAS_ADJUNTO } from '#lib/server/db/schema/index.ts';
import type { CategoriaAdjunto } from '#lib/modulos/adjuntos/tipos.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { leerObjeto } from '#lib/server/almacenamiento.ts';
import {
	ENTIDADES_ADJUNTO,
	eliminarArchivos,
	propietarioAdjunto
} from '#lib/modulos/adjuntos/adjuntos.server.ts';

function disposicion(nombre: string) {
	const ascii = nombre
		.normalize('NFD')
		.replace(/[^\x20-\x7e]/g, '')
		.replace(/["\\]/g, '_');
	return `inline; filename="${ascii || 'archivo'}"; filename*=UTF-8''${encodeURIComponent(nombre).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

async function obtenerAdjunto(id: number) {
	const [adjunto] = await db.select().from(adjuntos).where(eq(adjuntos.id, id)).limit(1);
	if (!adjunto) error(404, 'Archivo no encontrado');
	const owner = propietarioAdjunto(adjunto);
	if (!owner) error(404, 'Archivo no encontrado');
	return { adjunto, owner };
}

export async function GET({ params }) {
	const id = params.id;
	if (!Number.isSafeInteger(id) || id < 1) error(404, 'Archivo no encontrado');
	const { adjunto, owner } = await obtenerAdjunto(id);
	try {
		await requirePermission(ENTIDADES_ADJUNTO[owner.tipo].modulo, 'view');
	} catch (cause) {
		const visibleEnTaller =
			adjunto.categoria === 'recepcion' ||
			(owner.tipo === 'producto' && adjunto.categoria !== 'general');
		if (!visibleEnTaller) throw cause;
		await requirePermission(ENTIDADES_ADJUNTO.fabricacion.modulo, 'view');
	}

	let contenido: Buffer;
	try {
		contenido = await leerObjeto(adjunto.archivo_key);
	} catch {
		error(404, 'Archivo no encontrado');
	}

	return new Response(new Uint8Array(contenido), {
		headers: {
			'Content-Type': adjunto.mime_type || 'application/octet-stream',
			'Content-Disposition': disposicion(adjunto.nombre_original),
			'Cache-Control': 'private, max-age=3600',
			'X-Content-Type-Options': 'nosniff'
		}
	});
}

export async function DELETE({ params }) {
	const id = params.id;
	if (!Number.isSafeInteger(id) || id < 1) error(404, 'Archivo no encontrado');
	const { adjunto, owner } = await obtenerAdjunto(id);
	await requirePermission(ENTIDADES_ADJUNTO[owner.tipo].modulo, 'edit');

	await db.delete(adjuntos).where(eq(adjuntos.id, id));
	await eliminarArchivos([adjunto.archivo_key]);
	return new Response(null, { status: 204 });
}

export async function PATCH({ params, request }) {
	const id = params.id;
	if (!Number.isSafeInteger(id) || id < 1) error(404, 'Archivo no encontrado');
	const { adjunto, owner } = await obtenerAdjunto(id);
	await requirePermission(ENTIDADES_ADJUNTO[owner.tipo].modulo, 'edit');

	const { categoria } = (await request.json().catch(() => ({}))) as { categoria?: unknown };
	if (!CATEGORIAS_ADJUNTO.includes(categoria as CategoriaAdjunto))
		error(400, 'Categoría no válida');
	if (categoria !== 'general' && owner.tipo !== 'producto') {
		error(400, 'Solo los productos tienen planos y portada');
	}
	if (categoria !== 'general' && !adjunto.mime_type?.startsWith('image/')) {
		error(400, 'Planos y portada deben ser imágenes');
	}

	await db.transaction(async (tx) => {
		if (categoria === 'portada') {
			await tx
				.update(adjuntos)
				.set({ categoria: 'general' })
				.where(and(eq(adjuntos.producto_id, owner.id), eq(adjuntos.categoria, 'portada')));
		}
		await tx
			.update(adjuntos)
			.set({ categoria: categoria as CategoriaAdjunto })
			.where(eq(adjuntos.id, id));
	});
	return new Response(null, { status: 204 });
}
