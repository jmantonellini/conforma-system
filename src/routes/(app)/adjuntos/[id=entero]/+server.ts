import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { adjuntos, CATEGORIAS_ADJUNTO } from '#lib/server/db/schema/index.ts';
import type { CategoriaAdjunto } from '#lib/modulos/adjuntos/tipos.ts';
import { mensajeError } from '#lib/utils/errores.ts';
import { requirePermission } from '#lib/server/auth/permissions.ts';
import { exigirVerEntrega } from '#lib/modulos/entregas/acceso.server.ts';
import { claveMiniatura } from '#lib/server/archivos-claves.ts';
import { guardarMiniatura, responderArchivo } from '#lib/server/archivos.ts';
import {
	ENTIDADES_ADJUNTO,
	eliminarArchivos,
	propietarioAdjunto
} from '#lib/modulos/adjuntos/adjuntos.server.ts';

async function obtenerAdjunto(id: number) {
	const [adjunto] = await db.select().from(adjuntos).where(eq(adjuntos.id, id)).limit(1);
	if (!adjunto) error(404, 'Archivo no encontrado');
	const owner = propietarioAdjunto(adjunto);
	if (!owner) error(404, 'Archivo no encontrado');
	return { adjunto, owner };
}

async function miniaturaDe(adjunto: typeof adjuntos.$inferSelect) {
	if (!adjunto.mime_type?.startsWith('image/')) return null;
	if (!adjunto.miniatura) {
		try {
			await guardarMiniatura(adjunto.archivo_key);
		} catch (cause) {
			console.warn(`[adjuntos] Sin miniatura para ${adjunto.id}: ${mensajeError(cause, 'error')}`);
			return null;
		}
		await db
			.update(adjuntos)
			.set({ miniatura: true })
			.where(eq(adjuntos.archivo_key, adjunto.archivo_key));
	}
	return claveMiniatura(adjunto.archivo_key);
}

async function exigirEditable(owner: Awaited<ReturnType<typeof obtenerAdjunto>>['owner']) {
	await requirePermission(ENTIDADES_ADJUNTO[owner.tipo].modulo, 'edit');
	if (owner.tipo === 'entrega') error(400, 'Los comprobantes de una entrega no se modifican');
}

export async function GET({ params, url }) {
	const id = params.id;
	if (!Number.isSafeInteger(id) || id < 1) error(404, 'Archivo no encontrado');
	const { adjunto, owner } = await obtenerAdjunto(id);
	try {
		if (owner.tipo === 'entrega') await exigirVerEntrega(owner.id);
		else await requirePermission(ENTIDADES_ADJUNTO[owner.tipo].modulo, 'view');
	} catch (cause) {
		const visibleEnTaller =
			adjunto.categoria === 'recepcion' ||
			(owner.tipo === 'producto' && adjunto.categoria !== 'general');
		if (!visibleEnTaller) throw cause;
		await requirePermission(ENTIDADES_ADJUNTO.fabricacion.modulo, 'view');
	}

	const miniatura = url.searchParams.has('miniatura') ? await miniaturaDe(adjunto) : null;
	if (miniatura) {
		return responderArchivo({
			clave: miniatura,
			tipo: 'image/webp',
			nombre: adjunto.nombre_original
		});
	}
	return responderArchivo({
		clave: adjunto.archivo_key,
		tipo: adjunto.mime_type || 'application/octet-stream',
		nombre: adjunto.nombre_original
	});
}

export async function DELETE({ params }) {
	const id = params.id;
	if (!Number.isSafeInteger(id) || id < 1) error(404, 'Archivo no encontrado');
	const { adjunto, owner } = await obtenerAdjunto(id);
	await exigirEditable(owner);

	await db.delete(adjuntos).where(eq(adjuntos.id, id));
	await eliminarArchivos([adjunto.archivo_key]);
	return new Response(null, { status: 204 });
}

export async function PATCH({ params, request }) {
	const id = params.id;
	if (!Number.isSafeInteger(id) || id < 1) error(404, 'Archivo no encontrado');
	const { adjunto, owner } = await obtenerAdjunto(id);
	await exigirEditable(owner);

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
