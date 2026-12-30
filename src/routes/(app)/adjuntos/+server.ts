import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	adjuntos,
	cotizaciones,
	empleados,
	ordenes_fabricacion,
	pedidos,
	productos,
	unidades_fabricacion
} from '#lib/server/db/schema/index.ts';
import { requirePermission, requireUsuario } from '#lib/server/auth/permissions.ts';
import { guardarObjeto } from '#lib/server/almacenamiento.ts';
import {
	achicarFoto,
	eliminarConMiniatura,
	guardarMiniatura,
	nuevaClave
} from '#lib/server/archivos.ts';
import {
	ACCION_ADJUNTO,
	ENTIDAD_ADJUNTO,
	type CategoriaAdjunto,
	type TipoEntidadAdjunto
} from '#lib/modulos/adjuntos/tipos.ts';
import { ENTIDADES_ADJUNTO, eliminarArchivos } from '#lib/modulos/adjuntos/adjuntos.server.ts';

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_BATCH_SIZE = 25 * 1024 * 1024;
const LADO_DETALLE = 2400;
const LADO_FOTO = 1600;
const TIPOS_ARCHIVO = {
	'image/jpeg': 'webp',
	'image/png': 'webp',
	'image/webp': 'webp',
	'audio/ogg': 'ogg',
	'audio/mpeg': 'mp3',
	'audio/mp4': 'm4a',
	'audio/x-m4a': 'm4a',
	'audio/wav': 'wav',
	'audio/x-wav': 'wav',
	'video/mp4': 'mp4',
	'video/quicktime': 'mov',
	'application/pdf': 'pdf'
};

async function requirePermiso(
	tipo: TipoEntidadAdjunto,
	accion: (typeof ACCION_ADJUNTO)[keyof typeof ACCION_ADJUNTO]
) {
	if (tipo === ENTIDAD_ADJUNTO.PRODUCTO) {
		await requirePermission(ENTIDADES_ADJUNTO.producto.modulo, accion);
		return;
	}
	try {
		await requirePermission(ENTIDADES_ADJUNTO[tipo].modulo, ACCION_ADJUNTO.EDITAR);
	} catch (error) {
		const permiteCrear = tipo === ENTIDAD_ADJUNTO.COTIZACION || tipo === ENTIDAD_ADJUNTO.PEDIDO;
		if (!permiteCrear || accion !== ACCION_ADJUNTO.CREAR) throw error;
		await requirePermission(ENTIDADES_ADJUNTO[tipo].modulo, ACCION_ADJUNTO.CREAR);
	}
}

const CATEGORIAS_FOTOS: CategoriaAdjunto[] = ['recepcion', 'despacho'];

function categoriaPermitida(tipo: TipoEntidadAdjunto, pedida: FormDataEntryValue | null) {
	const permitidas: Partial<Record<TipoEntidadAdjunto, CategoriaAdjunto[]>> = {
		[ENTIDAD_ADJUNTO.PRODUCTO]: ['plano', 'portada'],
		[ENTIDAD_ADJUNTO.COTIZACION]: ['recepcion'],
		[ENTIDAD_ADJUNTO.PEDIDO]: ['recepcion', 'despacho']
	};
	const categoria = pedida as CategoriaAdjunto;
	return permitidas[tipo]?.includes(categoria) ? categoria : 'general';
}

async function entidadExiste(tipo: Exclude<TipoEntidadAdjunto, 'entrega'>, id: number) {
	const tablas = {
		[ENTIDAD_ADJUNTO.COTIZACION]: cotizaciones,
		[ENTIDAD_ADJUNTO.PEDIDO]: pedidos,
		[ENTIDAD_ADJUNTO.PRODUCTO]: productos,
		[ENTIDAD_ADJUNTO.FABRICACION]: ordenes_fabricacion,
		[ENTIDAD_ADJUNTO.UNIDAD]: unidades_fabricacion,
		[ENTIDAD_ADJUNTO.EMPLEADO]: empleados
	};
	const tabla = tablas[tipo];
	return db.select({ id: tabla.id }).from(tabla).where(eq(tabla.id, id)).limit(1);
}

export async function POST({ request }) {
	await requireUsuario('No autorizado');
	const formData = await request.formData();
	const tipoValor = formData.get('tipo');
	const entidadId = Number(formData.get('entidad_id'));
	if (
		typeof tipoValor !== 'string' ||
		!Object.values(ENTIDAD_ADJUNTO).includes(tipoValor as TipoEntidadAdjunto)
	) {
		return Response.json({ error: 'Tipo de entidad no válido' }, { status: 400 });
	}
	if (!Number.isSafeInteger(entidadId) || entidadId < 1) {
		return Response.json({ error: 'Entidad no encontrada' }, { status: 404 });
	}
	const tipo = tipoValor as TipoEntidadAdjunto;
	if (tipo === ENTIDAD_ADJUNTO.ENTREGA) {
		return Response.json({ error: 'Los comprobantes se cargan al entregar' }, { status: 400 });
	}
	const accion =
		formData.get('accion') === ACCION_ADJUNTO.EDITAR ? ACCION_ADJUNTO.EDITAR : ACCION_ADJUNTO.CREAR;
	await requirePermiso(tipo, accion);
	if (!(await entidadExiste(tipo, entidadId)).length) {
		return Response.json({ error: 'Entidad no encontrada' }, { status: 404 });
	}

	const archivos = formData
		.getAll('archivos')
		.filter((archivo): archivo is File => archivo instanceof File && archivo.size > 0);
	const categoria = categoriaPermitida(tipo, formData.get('categoria'));
	if (categoria === 'portada' && archivos.length !== 1) {
		return Response.json({ error: 'La portada es una sola imagen' }, { status: 400 });
	}
	if (!archivos.length) return Response.json({ error: 'No se enviaron archivos' }, { status: 400 });
	if (archivos.reduce((total, archivo) => total + archivo.size, 0) > MAX_BATCH_SIZE) {
		return Response.json({ error: 'El total de archivos no puede superar 25 MB' }, { status: 413 });
	}

	const resultados = [];
	for (const archivo of archivos) {
		const extension = TIPOS_ARCHIVO[archivo.type as keyof typeof TIPOS_ARCHIVO];
		if (!extension) {
			resultados.push({ nombre: archivo.name, error: `Tipo no permitido: ${archivo.type}` });
			continue;
		}
		if (archivo.size > MAX_FILE_SIZE) {
			resultados.push({ nombre: archivo.name, error: 'Archivo muy grande (máx. 25 MB)' });
			continue;
		}
		const esFoto = CATEGORIAS_FOTOS.includes(categoria);
		if (
			categoria !== 'general' &&
			!archivo.type.startsWith('image/') &&
			!(esFoto && archivo.type.startsWith('video/'))
		) {
			resultados.push({
				nombre: archivo.name,
				error: esFoto
					? 'Subí fotos (JPEG, PNG o WebP) o videos MP4 o MOV'
					: 'Planos y portada deben ser imágenes JPEG, PNG o WebP'
			});
			continue;
		}

		const esImagen = archivo.type.startsWith('image/');
		const mimeType = esImagen ? 'image/webp' : archivo.type;
		const archivoKey = nuevaClave(tipo, entidadId, extension);
		try {
			const original = Buffer.from(await archivo.arrayBuffer());
			const contenido = esImagen
				? await achicarFoto(original, esFoto ? LADO_FOTO : LADO_DETALLE, esFoto ? 82 : 88)
				: original;
			await guardarObjeto(archivoKey, contenido, mimeType);
			if (esImagen) await guardarMiniatura(archivoKey, contenido);

			const anteriores =
				categoria === 'portada'
					? await db
							.delete(adjuntos)
							.where(and(eq(adjuntos.producto_id, entidadId), eq(adjuntos.categoria, 'portada')))
							.returning({ archivo_key: adjuntos.archivo_key })
					: [];
			await eliminarArchivos(anteriores.map((a) => a.archivo_key));

			const [adjunto] = await db
				.insert(adjuntos)
				.values({
					[ENTIDADES_ADJUNTO[tipo].columna.name]: entidadId,
					nombre_original: archivo.name,
					archivo_key: archivoKey,
					mime_type: mimeType,
					categoria,
					miniatura: esImagen,
					tamano_bytes: contenido.length
				})
				.returning({ id: adjuntos.id });
			resultados.push({ nombre: archivo.name, id: adjunto.id });
		} catch (error) {
			await eliminarConMiniatura(archivoKey).catch(() => {});
			console.error('Error al guardar un archivo adjunto:', error);
			resultados.push({ nombre: archivo.name, error: 'No se pudo guardar el archivo' });
		}
	}

	return Response.json({ success: true, resultados });
}
