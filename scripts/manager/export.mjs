import fs from 'node:fs';
import path from 'node:path';

function leerCampos(texto) {
	const filas = [];
	let fila = [];
	let campo = '';
	let entreComillas = false;
	let citado = false;
	for (let i = 0; i < texto.length; i++) {
		const c = texto[i];
		if (entreComillas) {
			if (c === '\\') {
				const siguiente = texto[++i];
				if (siguiente === 'n') campo += '\n';
				else if (siguiente === 't') campo += '\t';
				else if (siguiente === 'x') {
					campo += String.fromCharCode(parseInt(texto.slice(i + 1, i + 3), 16));
					i += 2;
				} else campo += siguiente;
			} else if (c === "'") entreComillas = false;
			else campo += c;
		} else if (c === "'") {
			entreComillas = true;
			citado = true;
		} else if (c === ',') {
			fila.push(citado ? campo : campo.trim());
			campo = '';
			citado = false;
		} else if (c === '\n') {
			fila.push(citado ? campo : campo.trim());
			filas.push(fila);
			fila = [];
			campo = '';
			citado = false;
		} else if (c !== '\r') campo += c;
	}
	if (campo || fila.length) {
		fila.push(citado ? campo : campo.trim());
		filas.push(fila);
	}
	return filas;
}

export function leerExport(carpeta, reload) {
	const sqlReload = fs.readFileSync(reload, 'latin1');
	const tablas = new Map();
	const patron = /LOAD TABLE "\w+"\."(\w+)" \(([^)]*)\)\s+FROM '[^']*\/(\d+)\.dat'/g;
	for (const [, nombre, columnas, archivo] of sqlReload.matchAll(patron)) {
		tablas.set(nombre, { archivo, columnas: columnas.split(',').map((c) => c.replace(/"/g, '')) });
	}
	const cache = new Map();
	return (nombre) => {
		if (cache.has(nombre)) return cache.get(nombre);
		const tabla = tablas.get(nombre);
		if (!tabla) throw new Error(`La tabla ${nombre} no está en el export`);
		const texto = fs.readFileSync(path.join(carpeta, `${tabla.archivo}.dat`), 'latin1');
		const filas = leerCampos(texto).map((valores) => {
			if (valores.length !== tabla.columnas.length) {
				throw new Error(`${nombre}: ${valores.length} campos en vez de ${tabla.columnas.length}`);
			}
			return Object.fromEntries(tabla.columnas.map((c, i) => [c, valores[i]]));
		});
		cache.set(nombre, filas);
		return filas;
	};
}
