import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { guardarObjeto } from '#lib/server/almacenamiento.ts';
import {
	achicarFoto,
	eliminarConMiniatura,
	guardarMiniatura,
	nuevaClave
} from '#lib/server/archivos.ts';
import { db } from '#lib/server/db/index.ts';
import { adjuntos } from '#lib/server/db/schema/index.ts';
import type { Ejecutor } from '#lib/server/estados.ts';
import {
	entregaRegistrada,
	entregarOrdenTx,
	type Actor,
	type Comprobante
} from './circuito.server';
import type { DatosEntregar } from './ordenes.schema';
import { FOTOS_POR_ENTREGA } from './tipos';

const MAXIMO_BYTES = 25 * 1024 * 1024;
const FORMATOS = ['image/png', 'image/jpeg', 'image/webp'];

export type ArchivoEntrega = {
	categoria: 'entrega' | 'firma_recibe' | 'firma_entrega';
	archivo: File;
};

export function leerArchivosEntrega(cuerpo: FormData): ArchivoEntrega[] {
	const leer = (campo: string, categoria: ArchivoEntrega['categoria']) =>
		cuerpo
			.getAll(campo)
			.filter((archivo): archivo is File => archivo instanceof File && archivo.size > 0)
			.map((archivo) => ({ categoria, archivo }));
	const firmas = [
		...leer('firma', 'firma_recibe').slice(0, 1),
		...leer('firma_entrega', 'firma_entrega').slice(0, 1)
	];
	const fotos = leer('fotos', 'entrega');
	if (fotos.length > FOTOS_POR_ENTREGA) {
		error(400, `Se pueden cargar hasta ${FOTOS_POR_ENTREGA} fotos`);
	}
	const archivos = [...firmas, ...fotos];
	if (archivos.some(({ archivo }) => !FORMATOS.includes(archivo.type))) {
		error(400, 'Las fotos y firmas tienen que ser imágenes JPEG, PNG o WebP');
	}
	if (archivos.reduce((total, { archivo }) => total + archivo.size, 0) > MAXIMO_BYTES) {
		error(413, 'Las fotos no pueden superar 25 MB en total');
	}
	return archivos;
}

const NOMBRES = {
	firma_recibe: 'Firma de quien recibió.webp',
	firma_entrega: 'Firma de quien entregó.webp',
	entrega: 'Foto de la entrega.webp'
};

export async function registrarEntrega(
	datos: DatosEntregar,
	archivos: ArchivoEntrega[],
	actor: Actor
) {
	if (await db.transaction((tx) => entregaRegistrada(tx, datos, actor.acceso))) return;

	const imagenes = await Promise.all(
		archivos.map(async ({ categoria, archivo }) => {
			const original = Buffer.from(await archivo.arrayBuffer());
			const contenido = await (
				categoria === 'entrega' ? achicarFoto(original, 1600, 82) : achicarFoto(original, 800, 90)
			).catch(() => error(400, 'No se pudo leer una de las imágenes'));
			return { categoria, contenido, clave: nuevaClave('entrega', datos.id, 'webp') };
		})
	);
	let registrada = false;
	try {
		await Promise.all(
			imagenes.map(async ({ categoria, contenido, clave }) => {
				await guardarObjeto(clave, contenido, 'image/webp');
				if (categoria === 'entrega') await guardarMiniatura(clave, contenido);
			})
		);
		const comprobantes = imagenes.map<Comprobante>(({ categoria, contenido, clave }) => ({
			categoria,
			nombre_original: NOMBRES[categoria],
			archivo_key: clave,
			tamano_bytes: contenido.length,
			miniatura: categoria === 'entrega'
		}));
		registrada = await db.transaction((tx) => entregarOrdenTx(tx, datos, actor, comprobantes));
	} finally {
		if (!registrada) {
			await Promise.allSettled(imagenes.map(({ clave }) => eliminarConMiniatura(clave)));
		}
	}
}

export const comprobantesEntrega = (ordenId: number, ejecutor: Ejecutor = db) =>
	ejecutor
		.select({
			id: adjuntos.id,
			categoria: adjuntos.categoria,
			nombre: adjuntos.nombre_original,
			clave: adjuntos.archivo_key
		})
		.from(adjuntos)
		.where(eq(adjuntos.orden_entrega_id, ordenId))
		.orderBy(asc(adjuntos.id));
