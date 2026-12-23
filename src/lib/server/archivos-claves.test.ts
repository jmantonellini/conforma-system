import { describe, expect, it } from 'vitest';
import { claveArchivo, claveMiniatura, disposicion, vigenciaEnlace } from './archivos-claves';

describe('claves de archivos', () => {
	it('separa los archivos por empresa', () => {
		expect(
			claveArchivo({ empresaId: 7, entidad: 'pedido', id: 12, uuid: 'abc', extension: 'webp' })
		).toBe('e7/pedido/12-abc.webp');
	});

	it('guarda la miniatura al lado del original, también en claves viejas', () => {
		expect(claveMiniatura('e7/pedido/12-abc.webp')).toBe('e7/pedido/12-abc.mini.webp');
		expect(claveMiniatura('producto/3-x.jpg')).toBe('producto/3-x.mini.webp');
		expect(claveMiniatura('carpeta.v2/archivo')).toBe('carpeta.v2/archivo.mini.webp');
	});
});

describe('enlaces temporales', () => {
	it('son iguales dentro de la misma hora para aprovechar la caché del navegador', () => {
		const a = vigenciaEnlace(new Date('2026-12-23T15:01:00Z'));
		const b = vigenciaEnlace(new Date('2026-12-23T15:59:59Z'));
		expect(a).toEqual(b);
	});

	it('siguen vigentes una hora después de entregarlos', () => {
		const entregado = new Date('2026-12-23T15:59:59Z');
		const { inicio, segundos } = vigenciaEnlace(entregado);
		const vence = inicio.getTime() + segundos * 1000;
		expect(vence - entregado.getTime()).toBeGreaterThan(60 * 60 * 1000);
	});
});

it('codifica nombres con acentos y comillas', () => {
	expect(disposicion('Señal "1".pdf')).toBe(
		`inline; filename="Senal _1_.pdf"; filename*=UTF-8''Se%C3%B1al%20%221%22.pdf`
	);
});
