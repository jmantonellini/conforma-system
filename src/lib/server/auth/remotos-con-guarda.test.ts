import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const raiz = join(process.cwd(), 'src');
const GUARDAS = [
	'requirePermission',
	'requireAlguno',
	'requireUsuario',
	'requireImportes',
	'requirePlataforma'
];

const EXCEPCIONES: Record<string, string> = {
	'lib/modulos/auth/auth.remote.ts:login': 'Es el ingreso: todavía no hay sesión',
	'lib/modulos/auth/auth.remote.ts:logout': 'Solo borra la sesión de la propia cookie'
};

const SIN_GUARDA_PENDIENTE = 'lib/modulos/auth/auth.remote.ts:enviarFeedback';

const archivos = readdirSync(raiz, { recursive: true, encoding: 'utf8' })
	.filter((ruta) => ruta.endsWith('.remote.ts'))
	.map((ruta) => join(raiz, ruta));

function llamadas(nodo: ts.Node) {
	const nombres: string[] = [];
	const visitar = (hijo: ts.Node) => {
		if (ts.isCallExpression(hijo) && ts.isIdentifier(hijo.expression)) {
			nombres.push(hijo.expression.text);
		}
		ts.forEachChild(hijo, visitar);
	};
	visitar(nodo);
	return nombres;
}

function leer(ruta: string) {
	const fuente = ts.createSourceFile(ruta, readFileSync(ruta, 'utf8'), ts.ScriptTarget.Latest);
	const locales = new Map<string, ts.Node>();
	const importados = new Map<string, string>();
	const exportados: { nombre: string; llamada: ts.CallExpression }[] = [];
	for (const sentencia of fuente.statements) {
		if (ts.isImportDeclaration(sentencia)) {
			const origen = (sentencia.moduleSpecifier as ts.StringLiteral).text;
			const enlaces = sentencia.importClause?.namedBindings;
			if (!/\.server(\.ts)?$/.test(origen) || !enlaces || !ts.isNamedImports(enlaces)) continue;
			const base = origen.startsWith('#lib/')
				? join(raiz, 'lib', origen.slice(5))
				: resolve(dirname(ruta), origen);
			for (const { name } of enlaces.elements) {
				importados.set(name.text, base.endsWith('.ts') ? base : `${base}.ts`);
			}
		}
		if (ts.isFunctionDeclaration(sentencia) && sentencia.name) {
			locales.set(sentencia.name.text, sentencia);
		}
		if (!ts.isVariableStatement(sentencia)) continue;
		for (const { name, initializer } of sentencia.declarationList.declarations) {
			if (!ts.isIdentifier(name) || !initializer) continue;
			locales.set(name.text, initializer);
			if (!ts.isCallExpression(initializer)) continue;
			const tipo = initializer.expression.getText(fuente).split('.')[0];
			if (tipo === 'command' || tipo === 'form') {
				exportados.push({ nombre: name.text, llamada: initializer });
			}
		}
	}
	return { locales, importados, exportados };
}

function tieneGuarda(
	nodo: ts.Node,
	archivo: ReturnType<typeof leer>,
	vistos = new Set<ts.Node>()
): boolean {
	return llamadas(nodo).some((nombre) => {
		if (GUARDAS.includes(nombre)) return true;
		const origen = archivo.importados.get(nombre);
		const destino = origen ? leer(origen) : archivo;
		const funcion = destino.locales.get(nombre);
		if (!funcion || vistos.has(funcion)) return false;
		vistos.add(funcion);
		return tieneGuarda(funcion, destino, vistos);
	});
}

function remotos(ruta: string) {
	const archivo = leer(ruta);
	return archivo.exportados.map(({ nombre, llamada }) => ({
		id: `${relative(raiz, ruta)}:${nombre}`,
		guardado: tieneGuarda(llamada, archivo)
	}));
}

describe('commands y forms remotos', () => {
	const todos = archivos.flatMap(remotos);

	it('todos piden usuario o permiso, salvo las excepciones justificadas', () => {
		expect(todos.length).toBeGreaterThan(100);
		expect(
			todos
				.filter((r) => !r.guardado && !EXCEPCIONES[r.id] && r.id !== SIN_GUARDA_PENDIENTE)
				.map((r) => r.id)
		).toEqual([]);
	});

	it.fails('enviarFeedback pide usuario en la propia función', () => {
		expect(todos.find((r) => r.id === SIN_GUARDA_PENDIENTE)?.guardado).toBe(true);
	});

	it('no quedan excepciones de más', () => {
		const sinGuarda = todos.filter((r) => !r.guardado).map((r) => r.id);
		expect(Object.keys(EXCEPCIONES).filter((id) => !sinGuarda.includes(id))).toEqual([]);
	});
});
