let actual: object | undefined;

export const usarTx = (tx: object | undefined) => {
	actual = tx;
};

export async function baseEnTransaccion(importar: () => Promise<unknown>) {
	const original = (await importar()) as { db: object };
	const db = new Proxy(original.db, {
		get(base, propiedad) {
			const destino = actual ?? base;
			const valor = Reflect.get(destino, propiedad);
			return typeof valor === 'function' ? valor.bind(destino) : valor;
		}
	});
	return { ...original, db };
}
