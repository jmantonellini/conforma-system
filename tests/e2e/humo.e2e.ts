import { expect, test, type Page } from '@playwright/test';

type Pantalla = [ruta: string, ...botones: string[]];

const ID = 900001;

const grupos: Record<string, Pantalla[]> = {
	'inicio y comercial': [
		['/'],
		['/notificaciones'],
		['/reportes'],
		['/reportes?seccion=entregas'],
		['/reportes?seccion=personal'],
		['/tareas', 'Nueva tarea', 'Editar'],
		['/contactos'],
		['/contactos/crear'],
		['/contactos/importar'],
		[`/contactos/${ID}`, 'Editar'],
		['/cotizaciones'],
		['/cotizaciones/crear'],
		[`/cotizaciones/${ID}`, 'Editar', 'Editar > Cambiar moneda'],
		['/pedidos'],
		['/pedidos/crear'],
		[
			`/pedidos/${ID}`,
			'Editar',
			'Editar > Cambiar moneda',
			'Ajustar precio',
			'+ Registrar',
			'Cargar',
			'Retener envío'
		],
		[`/pedidos/${ID}/editar`]
	],
	'producción y depósito': [
		['/fabricacion'],
		['/fabricacion/crear'],
		[`/fabricacion/${ID}`, 'Editar', 'Preparar insumos'],
		['/fabricacion/escapes'],
		[`/fabricacion/escapes/${ID}`],
		['/productos'],
		['/productos/crear'],
		[`/productos/${ID}`, 'Editar'],
		['/insumos'],
		['/insumos/crear'],
		['/insumos/importar'],
		['/insumos/movimientos'],
		['/insumos/plantillas', 'Nueva plantilla'],
		['/insumos/reponer'],
		[`/insumos/${ID}`, 'Editar'],
		['/compras'],
		['/compras/nueva'],
		[`/compras/${ID}`],
		[`/compras/${ID}/editar`],
		[`/compras/${ID + 1}`, 'Registrar recepción'],
		['/stock', '+ Registrar movimiento'],
		['/envios', 'Transportistas'],
		['/entregas'],
		['/entregas/nueva'],
		[`/entregas/${ID}`, 'Preparar'],
		[`/entregas/${ID}/editar`],
		[`/entregas/${ID + 1}`, 'Entregar', 'Cargar en vehículo'],
		['/reparto', 'Entregar'],
		['/entregas/lugares', 'Nuevo lugar', 'Editar']
	],
	finanzas: [
		['/finanzas', 'Nueva cuenta', 'Movimiento'],
		[`/finanzas/cuentas/${ID}`, 'Chequeras', 'Editar', 'Movimiento'],
		[`/finanzas/cuentas/${ID}/extracto`],
		['/finanzas/cheques', 'Depositar'],
		['/finanzas/cheques/propios', 'Cheque sin factura', 'Corregir número o fecha'],
		['/finanzas/clientes'],
		[`/finanzas/clientes/${ID}`, 'Dar de baja saldo'],
		['/finanzas/cobranzas'],
		['/finanzas/cobranzas/nuevo'],
		[`/finanzas/cobranzas/${ID}`, 'Ver asiento', 'Anular', 'Imputar saldo'],
		['/finanzas/compras'],
		['/finanzas/compras/nuevo'],
		[`/finanzas/compras/${ID}`, 'Ver asiento'],
		[`/finanzas/compras/${ID}/editar`],
		['/finanzas/contabilidad?vista=plan', 'Nueva cuenta'],
		['/finanzas/facturas', 'Datos fiscales'],
		['/finanzas/facturas/arca'],
		['/finanzas/facturas/nueva'],
		[`/finanzas/facturas/${ID}`, 'Ver asiento', 'Vincular a pedido'],
		['/finanzas/impuestos'],
		['/finanzas/pagos'],
		['/finanzas/pagos/nueva'],
		[`/finanzas/pagos/${ID}`, 'Ver asiento', 'Anular'],
		['/finanzas/proveedores'],
		[`/finanzas/proveedores/${ID}`, 'Editar'],
		['/finanzas/retenciones', 'Editar']
	],
	'configuración y personal': [
		['/configuracion/depositos', 'Nuevo depósito', 'Editar'],
		['/configuracion/empresa'],
		['/configuracion/sedes', 'Nueva sede', 'Editar'],
		['/personal'],
		['/personal/nuevo'],
		[`/personal/${ID}`, 'Dar de baja'],
		[`/personal/${ID}/editar`],
		[`/personal/${ID + 1}`, 'Reincorporar', 'Corregir la baja'],
		['/personal/estructura', 'Nuevo departamento', 'Nuevo puesto'],
		['/configuracion/estados', '+ Nueva categoría'],
		['/configuracion/roles', 'Nuevo rol'],
		['/configuracion/tipos-materiales'],
		['/configuracion/usuarios', 'Nuevo usuario', 'Editar'],
		['/plataforma', 'Nueva empresa', 'Editar'],
		['/suscripcion']
	]
};

const exacto = (texto: string) => new RegExp(`^\\s*${texto.replace(/[+]/g, '\\+')}\\s*$`);

async function abrir(page: Page, ruta: string) {
	await page.goto(ruta, { waitUntil: 'networkidle' });
	await expect(page).toHaveURL((url) => url.pathname + url.search === ruta);
	await expect(page.locator('main')).toContainText(/\S/);
	await expect(page.locator('main .loading')).toHaveCount(0);
}

test.describe('humo', () => {
	test.describe.configure({ mode: 'parallel' });
	test.skip(!process.env.TEST_DATABASE_URL, 'requires an isolated TEST_DATABASE_URL');

	test.beforeEach(async ({ context, baseURL }) => {
		await context.addCookies([{ name: 'session', value: 'e2e-test-session', url: baseURL! }]);
	});

	for (const [grupo, pantallas] of Object.entries(grupos)) {
		test(grupo, async ({ page }) => {
			test.setTimeout(90_000);
			page.setDefaultTimeout(5_000);
			let actual = '';
			const errores: string[] = [];
			const anotar = (error: string) => errores.push(`${actual}: ${error}`);
			page.on('pageerror', (error) => anotar(error.message));
			page.on('console', (mensaje) => {
				if (mensaje.type() === 'error') anotar(`${mensaje.text()} ${mensaje.location().url}`);
			});
			page.on('response', (respuesta) => {
				if (respuesta.status() >= 500) anotar(`${respuesta.status()} ${respuesta.url()}`);
			});

			for (const [ruta, ...botones] of pantallas) {
				for (const boton of botones.length ? botones : [null]) {
					actual = boton ? `${ruta} [${boton}]` : ruta;
					try {
						await abrir(page, ruta);
						if (!boton) continue;
						for (const paso of boton.split(' > ')) {
							await page
								.locator('button')
								.filter({ hasText: exacto(paso) })
								.first()
								.dispatchEvent('click');
							await expect(
								page
									.locator('dialog[open], .modal-open')
									.or(page.getByRole('button', { name: /^(Cancelar|Guardar)/ }))
									.first()
							).toBeVisible();
						}
						await page.waitForLoadState('networkidle');
					} catch (error) {
						anotar((error as Error).message.split('\n').slice(0, 6).join(' | '));
					}
				}
			}

			expect(errores).toEqual([]);
		});
	}
});
