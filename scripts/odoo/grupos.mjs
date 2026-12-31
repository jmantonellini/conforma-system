export async function agruparInsumos({ tablas, avisar }) {
	for (const tabla of tablas) {
		if (tabla.startsWith('cleangroup_substitution')) avisar('grupo sin importar', tabla);
	}
}
