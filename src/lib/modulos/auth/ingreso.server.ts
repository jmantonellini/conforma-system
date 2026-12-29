import { error } from '@sveltejs/kit';
import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { comoSistema } from '#lib/server/db/contexto.ts';
import { db } from '#lib/server/db/index.ts';
import { usuarios } from '#lib/server/db/schema/index.ts';
import { admiteEmpresa, type Inquilino } from '#lib/server/inquilino.ts';
import { claveIntento, olvidarIntentos, reservarIntento } from './intentos.server';

const HASH_SIN_USUARIO = '$2b$10$GSyVkFu1vxB4fmHVnEB6kOB0wI38bMv51nkXPmx2HoWIxOBXULJ62';

export async function verificarCredenciales(datos: {
	username: string;
	password: string;
	inquilino: Inquilino;
	ip: string;
}) {
	const { username, password, inquilino, ip } = datos;
	const [user] = await comoSistema(() =>
		db
			.select()
			.from(usuarios)
			.where(sql`lower(${usuarios.username}) = ${username}`)
			.limit(1)
	);

	const clave = claveIntento(username, ip);
	if (!reservarIntento(clave)) {
		console.warn(`[login] Rechazado "${username}": demasiados intentos (ip ${ip})`);
		error(429, 'Demasiados intentos fallidos. Esperá 15 minutos y volvé a intentar.');
	}

	const impedimento = !user
		? 'usuario inexistente'
		: !admiteEmpresa(inquilino, user.empresa_id)
			? 'usuario de otra empresa'
			: !user.activo
				? 'usuario inactivo'
				: null;
	const coincide = await bcrypt.compare(
		password,
		impedimento || !user ? HASH_SIN_USUARIO : user.password_hash
	);
	if (impedimento || !user || !coincide) {
		console.warn(
			`[login] Rechazado "${username}": ${impedimento ?? 'contraseña incorrecta'} (ip ${ip})`
		);
		error(400, 'Credenciales inválidas');
	}
	olvidarIntentos(clave);
	return user;
}
