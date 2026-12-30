import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comoSistema, contextoActual } from '#lib/server/db/contexto.ts';
import { db, type Tx } from '#lib/server/db/index.ts';
import { conDatosConfirmados } from '#lib/server/db/prueba.ts';
import { crearFacturaDePrueba } from '#lib/server/db/prueba-datos.ts';
import { empresas, factura_lineas, facturas } from '#lib/server/db/schema/index.ts';
import type { SolicitudArca } from '#lib/server/integraciones/arca-facturacion.ts';
import { desvincularPedido } from './facturas-vinculo.server';
import {
	acreditableDe,
	autorizarFactura,
	eliminarSinCae,
	exigirFacturacionPropia
} from './facturas.server';

const arca = vi.hoisted(() => ({
	simulada: false,
	ajena: false,
	emitidos: new Map<number, SolicitudArca>(),
	alEmitir: null as null | ((numero: number) => Promise<void> | void),
	alConsultar: null as null | (() => void)
}));

const caeDe = (numero: number) => String(70_000_000_000_000 + numero);

vi.mock('#lib/server/integraciones/arca-facturacion.ts', () => ({
	facturacionSimulada: () => arca.simulada,
	ultimoAutorizado: async () => Math.max(0, ...arca.emitidos.keys()),
	consultarComprobante: async (_pv: number, _tipo: number, numero: number) => {
		arca.alConsultar?.();
		const s = arca.emitidos.get(numero);
		if (!s) return null;
		return {
			resultado: 'A',
			codAutorizacion: caeDe(numero),
			fchVto: s.fecha,
			docNro: s.documento,
			impTotal: s.total,
			cbteFch: s.fecha
		};
	},
	autorizarComprobante: async (numero: number, s: SolicitudArca) => {
		await arca.alEmitir?.(numero);
		arca.emitidos.set(numero, s);
		return { aprobado: true, cae: caeDe(numero), vencimiento: s.fecha, mensaje: null };
	}
}));

vi.mock('$app/env/private', async (original) => ({
	...(await original<object>()),
	ARCA_CUIT: '30541575231',
	ARCA_CERT: 'certificado',
	ARCA_PRIVATE_KEY: 'clave',
	get ARCA_EMPRESA_ID() {
		const contexto = contextoActual();
		return contexto.tipo === 'empresa' && !arca.ajena ? String(contexto.empresaId) : undefined;
	}
}));

const cortar = () => {
	throw new Error('timeout');
};

async function pendiente(
	contacto_id: number,
	valores: Partial<typeof facturas.$inferInsert> = {},
	total = 121
) {
	return db.transaction(async (tx) => {
		const factura = await crearFacturaDePrueba(tx, contacto_id, {
			numero: null,
			cae: null,
			estado: 'pendiente',
			total,
			...valores
		});
		await tx.insert(factura_lineas).values({
			factura_id: factura.id,
			orden: 1,
			descripcion: 'Trabajo',
			cantidad: 1,
			precio_unitario: total,
			importe: total
		});
		return factura.id;
	});
}

const leer = async (id: number) => (await db.select().from(facturas).where(eq(facturas.id, id)))[0];

function perderRespuesta() {
	arca.alEmitir = null;
	arca.alConsultar = cortar;
	const original = arca.emitidos.set.bind(arca.emitidos);
	vi.spyOn(arca.emitidos, 'set').mockImplementationOnce((numero, solicitud) => {
		original(numero, solicitud);
		return cortar();
	});
}

beforeEach(() => {
	vi.restoreAllMocks();
	arca.simulada = false;
	arca.ajena = false;
	arca.emitidos.clear();
	arca.alEmitir = null;
	arca.alConsultar = null;
});

describe('empresa sin facturación propia', () => {
	it('no emite, no reintenta ni descarta contra ARCA', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const id = await pendiente(cliente.id, { numero_intentado: 1 });
			arca.ajena = true;
			const consultar = vi.fn();
			arca.alConsultar = consultar;
			const rechazo = {
				status: 400,
				body: { message: expect.stringContaining('todavía no está conectada con ARCA') }
			};
			await expect(exigirFacturacionPropia()).rejects.toMatchObject(rechazo);
			await expect(autorizarFactura(id, usuario.id)).rejects.toMatchObject(rechazo);
			await expect(eliminarSinCae(id, usuario.id)).rejects.toMatchObject(rechazo);
			expect(arca.emitidos.size).toBe(0);
			expect(consultar).not.toHaveBeenCalled();
			expect(await leer(id)).toMatchObject({ estado: 'pendiente', numero: null });
		}));

	it('en modo simulado factura como siempre', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			arca.ajena = true;
			arca.simulada = true;
			const id = await pendiente(cliente.id);
			await expect(autorizarFactura(id, usuario.id)).resolves.toMatchObject({
				estado: 'autorizada'
			});
		}));
});

describe('autorizarFactura sin respuesta de ARCA', () => {
	it('recupera el CAE del número intentado aunque después se haya emitido otra', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const a = await pendiente(cliente.id);
			const b = await pendiente(cliente.id);
			perderRespuesta();
			await expect(autorizarFactura(a, usuario.id)).resolves.toMatchObject({
				estado: 'pendiente'
			});
			arca.alConsultar = null;

			await expect(autorizarFactura(b, usuario.id)).resolves.toMatchObject({ numero: 2 });
			await expect(autorizarFactura(a, usuario.id)).resolves.toMatchObject({
				estado: 'autorizada',
				numero: 1
			});
			expect(await leer(a)).toMatchObject({ numero: 1, cae: caeDe(1) });
			expect(arca.emitidos.size).toBe(2);
		}));

	it('guarda el número antes de pedirlo, fuera de la transacción', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const id = await pendiente(cliente.id);
			let guardado: number | null = null;
			arca.alEmitir = async () => {
				guardado = (await leer(id)).numero_intentado;
			};
			await autorizarFactura(id, usuario.id);
			expect(guardado).toBe(1);
		}));

	it('no pide otro número mientras no pueda consultar el intentado', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const id = await pendiente(cliente.id);
			perderRespuesta();
			await autorizarFactura(id, usuario.id);
			await expect(autorizarFactura(id, usuario.id)).resolves.toMatchObject({
				estado: 'pendiente',
				numero: null
			});
			expect(arca.emitidos.size).toBe(1);
		}));

	it('pide un número nuevo si el intentado no se emitió o es de otro comprobante', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const nunca = await pendiente(cliente.id);
			arca.alEmitir = cortar;
			await autorizarFactura(nunca, usuario.id);
			arca.alEmitir = null;
			await expect(autorizarFactura(nunca, usuario.id)).resolves.toMatchObject({ numero: 1 });

			const distinta = await pendiente(cliente.id);
			perderRespuesta();
			await autorizarFactura(distinta, usuario.id);
			arca.alConsultar = null;
			arca.emitidos.set(2, { ...arca.emitidos.get(2)!, total: 999 });
			await expect(autorizarFactura(distinta, usuario.id)).resolves.toMatchObject({ numero: 3 });
		}));

	it('sin número intentado sigue recuperando el último comprobante si coincide', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const vieja = await pendiente(cliente.id);
			perderRespuesta();
			await autorizarFactura(vieja, usuario.id);
			arca.alConsultar = null;
			await db.update(facturas).set({ numero_intentado: null }).where(eq(facturas.id, vieja));
			await expect(autorizarFactura(vieja, usuario.id)).resolves.toMatchObject({ numero: 1 });
			expect(arca.emitidos.size).toBe(1);
		}));
});

describe('tope de las notas de crédito', () => {
	const preparar = async (empresaId: number, clienteId: number) => {
		await db.update(empresas).set({ cuit: '30541575231' }).where(eq(empresas.id, empresaId));
		const factura = await db.transaction((tx) =>
			crearFacturaDePrueba(tx, clienteId, { total: 121 })
		);
		const nota = (total = 121) =>
			pendiente(clienteId, { tipo: 'NCA', factura_asociada_id: factura.id }, total);
		return { factura, nota };
	};

	it.each([true, false])('se vuelve a controlar al autorizar (simulada: %s)', (simulada) =>
		conDatosConfirmados(async ({ id, cliente, usuario }) => {
			arca.simulada = simulada;
			const { nota } = await preparar(id, cliente.id);
			const primera = await nota();
			const segunda = await nota(60.5);
			await expect(autorizarFactura(segunda, usuario.id)).resolves.toMatchObject({
				estado: 'autorizada'
			});
			await expect(autorizarFactura(primera, usuario.id)).rejects.toMatchObject({ status: 400 });
			expect(await leer(primera)).toMatchObject({ estado: 'pendiente', numero: null });
			const resto = await nota(60.5);
			await expect(autorizarFactura(resto, usuario.id)).resolves.toMatchObject({
				estado: 'autorizada'
			});
		})
	);

	it('cuenta la que quedó sin confirmar y permite recuperarla', () =>
		conDatosConfirmados(async ({ id, cliente, usuario }) => {
			const { factura, nota } = await preparar(id, cliente.id);
			const primera = await nota();
			perderRespuesta();
			await autorizarFactura(primera, usuario.id);
			arca.alConsultar = null;
			expect(await acreditableDe(db, factura)).toBe(0);
			await expect(autorizarFactura(await nota(), usuario.id)).rejects.toMatchObject({
				status: 400
			});
			await expect(autorizarFactura(primera, usuario.id)).resolves.toMatchObject({ numero: 1 });
			expect(arca.emitidos.size).toBe(1);
		}));
});

describe('descartar una factura sin CAE', () => {
	const perdida = async (clienteId: number, usuarioId: number) => {
		const id = await pendiente(clienteId);
		perderRespuesta();
		await autorizarFactura(id, usuarioId);
		arca.alConsultar = null;
		return id;
	};

	it('borra la que nunca se envió y la que ARCA no llegó a emitir', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			for (const numero_intentado of [null, 1]) {
				const id = await pendiente(cliente.id, { numero_intentado });
				await expect(eliminarSinCae(id, usuario.id)).resolves.toMatchObject({ descartada: true });
				expect(await leer(id)).toBeUndefined();
			}
			expect(arca.emitidos.size).toBe(0);
		}));

	it('si ARCA la había aprobado queda autorizada y no se emite otra', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const id = await perdida(cliente.id, usuario.id);
			await expect(eliminarSinCae(id, usuario.id)).resolves.toMatchObject({
				descartada: false,
				numero: 1
			});
			expect(await leer(id)).toMatchObject({ estado: 'autorizada', numero: 1, cae: caeDe(1) });
			expect(arca.emitidos.size).toBe(1);
		}));

	it('borra si el número es de otro comprobante en ARCA', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const id = await perdida(cliente.id, usuario.id);
			arca.emitidos.set(1, { ...arca.emitidos.get(1)!, total: 999 });
			await expect(eliminarSinCae(id, usuario.id)).resolves.toMatchObject({ descartada: true });
			expect(await leer(id)).toBeUndefined();
		}));

	it('borra la vieja si la corregida, con los mismos datos, tomó el número', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const vieja = await pendiente(cliente.id);
			arca.alEmitir = cortar;
			await autorizarFactura(vieja, usuario.id);
			arca.alEmitir = null;
			const corregida = await pendiente(cliente.id);
			await expect(autorizarFactura(corregida, usuario.id)).resolves.toMatchObject({ numero: 1 });
			await expect(eliminarSinCae(vieja, usuario.id)).resolves.toMatchObject({ descartada: true });
			expect(await leer(vieja)).toBeUndefined();
			expect(await leer(corregida)).toMatchObject({ estado: 'autorizada', numero: 1 });
		}));

	it('no la borra si no se puede verificar', () =>
		conDatosConfirmados(async ({ cliente, usuario }) => {
			const id = await perdida(cliente.id, usuario.id);
			arca.alConsultar = cortar;
			await expect(eliminarSinCae(id, usuario.id)).rejects.toMatchObject({ status: 400 });
			arca.alConsultar = null;
			arca.simulada = true;
			await expect(eliminarSinCae(id, usuario.id)).rejects.toMatchObject({ status: 400 });
			expect(await leer(id)).toMatchObject({ estado: 'pendiente', numero_intentado: 1 });
		}));
});

describe('bloqueos entre la factura y sus notas', () => {
	const esperarBloqueo = (consulta: string) =>
		vi.waitFor(
			async () => {
				const { rows } = await comoSistema(() =>
					db.execute(
						sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like ${consulta}`
					)
				);
				expect(rows.length).toBeGreaterThan(0);
			},
			{ timeout: 3000, interval: 50 }
		);
	const bloquear = (tx: Tx, id: number) =>
		tx.select({ id: facturas.id }).from(facturas).where(eq(facturas.id, id)).for('update');
	const cruzar = async (
		primero: number,
		segundo: number,
		consulta: string,
		accion: () => Promise<unknown>
	) => {
		let resultado: Promise<unknown> | undefined;
		try {
			await db.transaction(async (tx) => {
				await tx.execute(sql`set local lock_timeout = '1s'`);
				await bloquear(tx, primero);
				resultado = accion().catch((causa: unknown) => causa);
				await esperarBloqueo(consulta);
				await bloquear(tx, segundo);
			});
		} finally {
			await resultado;
		}
		return resultado;
	};
	const preparar = async (empresaId: number, clienteId: number) => {
		await db.update(empresas).set({ cuit: '30541575231' }).where(eq(empresas.id, empresaId));
		const factura = await db.transaction((tx) => crearFacturaDePrueba(tx, clienteId));
		const nota = await pendiente(
			clienteId,
			{ tipo: 'NCA', factura_asociada_id: factura.id },
			factura.total
		);
		return { factura, nota };
	};

	it('autorizar una nota no retiene la factura mientras espera guardar el número', () =>
		conDatosConfirmados(async ({ id, cliente, usuario }) => {
			const { factura, nota } = await preparar(id, cliente.id);
			await expect(
				cruzar(nota, factura.id, 'update "facturas"%"numero_intentado"%', () =>
					autorizarFactura(nota, usuario.id)
				)
			).resolves.toMatchObject({ estado: 'autorizada' });
		}));

	it('desvincular bloquea primero la factura y después sus notas', () =>
		conDatosConfirmados(async ({ id, cliente, usuario }) => {
			const { factura, nota } = await preparar(id, cliente.id);
			await db.update(facturas).set({ observaciones: 'x' }).where(eq(facturas.id, factura.id));
			await expect(
				cruzar(factura.id, nota, 'select%"factura_asociada_id" = %for update%', () =>
					desvincularPedido(factura.id, usuario.id)
				)
			).resolves.toMatchObject({ status: 409 });
		}));
});
