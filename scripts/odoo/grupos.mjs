export async function agruparInsumos({
	leer,
	erp,
	de,
	vincular,
	insertar,
	contar,
	avisar,
	c,
	productos
}) {
	const actuales = (await erp.query(`select id, nombre from grupos_reposicion`)).rows;
	const integrantes = new Map();
	for (const grupo of await leer('cleangroup_substitution_group')) {
		const nombre = c.traducido(grupo.name);
		const propios = productos
			.filter((producto) => producto.substitution_group_id === grupo.id)
			.map((producto) => ({ insumo: de('insumo', producto.id), activo: producto.active }))
			.filter(({ insumo }) => insumo);
		integrantes.set(
			grupo.id,
			propios.sort((a, b) => Number(b.activo) - Number(a.activo)).map(({ insumo }) => insumo)
		);
		if (grupo.active === false) continue;
		const unidad_id = de('unidad', grupo.uom_id);
		const id = await vincular(
			'grupo',
			grupo.id,
			() => actuales.find((actual) => c.clave(actual.nombre) === c.clave(nombre))?.id,
			() => insertar('grupos_reposicion', { nombre, unidad_id })
		);
		for (const insumo of integrantes.get(grupo.id)) {
			const { rowCount } = await erp.query(
				`update insumos set grupo_reposicion_id = $2 where id = $1 and grupo_reposicion_id is null and unidad_id is not distinct from (select unidad_id from grupos_reposicion where id = $2)`,
				[insumo, id]
			);
			contar('insumos agrupados', rowCount);
		}
		const { rows } = await erp.query(
			`select count(*)::int n from insumos where id = any($1) and grupo_reposicion_id is distinct from $2`,
			[integrantes.get(grupo.id), id]
		);
		if (rows[0].n) avisar('insumos fuera de su grupo por la unidad', `${nombre}: ${rows[0].n}`);
	}
	for (const regla of await leer('cleangroup_substitution_reorder')) {
		const grupo_id = de('grupo', regla.group_id);
		const deposito_id = de('deposito', regla.warehouse_id);
		const minimo = Number(regla.min_qty);
		if (!grupo_id || !deposito_id || !(minimo > 0)) {
			avisar('regla de grupo sin mínimo o sin depósito', String(regla.id));
			continue;
		}
		const { rowCount } = await erp.query(
			`insert into reglas_reposicion (grupo_id, deposito_id, minimo, maximo) values ($1, $2, $3, $4) on conflict (grupo_id, deposito_id) do nothing`,
			[grupo_id, deposito_id, minimo, Math.max(minimo, Number(regla.max_qty) || 0)]
		);
		contar('reglas de grupos', rowCount);
	}
	return integrantes;
}
