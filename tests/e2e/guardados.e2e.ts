import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';

const marca = Date.now().toString().slice(-8);
const nombres = {
	cliente: `Guardados Cliente A ${marca}`,
	otroCliente: `Guardados Cliente B ${marca}`,
	proveedor: `Guardados Proveedor ${marca}`,
	insumo: `Guardados Insumo ${marca}`,
	caja: `Guardados Caja ${marca}`,
	empleado: `Recibe${marca}`,
	cuenta: `Guardados Gasto ${marca}`
};

let base: Client;
let errores: string[];
const ids = {
	cliente: 0,
	otroCliente: 0,
	proveedor: 0,
	insumo: 0,
	caja: 0,
	empleado: 0,
	cuenta: 0
};

async function filas<T = Record<string, unknown>>(consulta: string, valores: unknown[] = []) {
	return (await base.query(consulta, valores)).rows as T[];
}

async function alta(consulta: string, valores: unknown[]) {
	return (await filas<{ id: number }>(`${consulta} RETURNING id`, valores))[0].id;
}

async function abrir(page: Page, ruta: string) {
	await page.goto(ruta, { waitUntil: 'networkidle' });
	await expect(page.locator('main .loading')).toHaveCount(0);
}

async function elegir(page: Page, campo: string, texto: string) {
	await page.getByRole('combobox', { name: campo, exact: true }).fill(texto);
	await page.getByRole('option', { name: texto }).click();
}

function idDeUrl(page: Page) {
	return Number(new URL(page.url()).pathname.split('/').pop());
}

test.describe('guardados por la interfaz', () => {
	test.describe.configure({ mode: 'default' });
	test.skip(!process.env.TEST_DATABASE_URL, 'requires an isolated TEST_DATABASE_URL');

	test.beforeAll(async () => {
		base = new Client({ connectionString: process.env.TEST_DATABASE_URL });
		await base.connect();
		await base.query(
			"SELECT set_config('app.empresa_id', (SELECT min(id) FROM empresas)::text, false)"
		);
		const contacto = 'INSERT INTO contactos (razon_social, es_cliente) VALUES ($1, $2)';
		ids.cliente = await alta(contacto, [nombres.cliente, true]);
		ids.otroCliente = await alta(contacto, [nombres.otroCliente, true]);
		ids.proveedor = await alta('INSERT INTO proveedores (contacto_id) VALUES ($1)', [
			await alta(contacto, [nombres.proveedor, false])
		]);
		ids.insumo = await alta('INSERT INTO insumos (codigo, nombre) VALUES ($1, $2)', [
			`GUA-${marca}`,
			nombres.insumo
		]);
		ids.caja = await alta(
			"INSERT INTO cuentas_fondos (nombre, tipo, moneda) VALUES ($1, 'caja', 'ARS')",
			[nombres.caja]
		);
		ids.empleado = await alta('INSERT INTO empleados (nombre, apellido) VALUES ($1, $2)', [
			'Guardados',
			nombres.empleado
		]);
		ids.cuenta = await alta(
			"INSERT INTO cuentas_contables (codigo, nombre, tipo) VALUES ($1, $2, 'egreso')",
			[`G.${marca}`, nombres.cuenta]
		);
	});

	test.afterAll(async () => {
		await base?.end();
	});

	test.beforeEach(async ({ context, page, baseURL }) => {
		test.setTimeout(90_000);
		page.setDefaultTimeout(10_000);
		await context.addCookies([{ name: 'session', value: 'e2e-test-session', url: baseURL! }]);
		errores = [];
		page.on('pageerror', (error) => errores.push(error.message));
		page.on('console', (mensaje) => {
			if (mensaje.type() === 'error') errores.push(`${mensaje.text()} ${mensaje.location().url}`);
		});
		page.on('response', (respuesta) => {
			if (respuesta.status() >= 500) errores.push(`${respuesta.status()} ${respuesta.url()}`);
		});
	});

	test.afterEach(() => {
		expect.soft(errores).toEqual([]);
	});

	test('contacto: alta, edición en la ficha y persistencia', async ({ page }) => {
		const razonSocial = `Guardados Contacto ${marca}`;
		await abrir(page, '/contactos/crear');
		await page.getByLabel('Razón social').fill(razonSocial);
		await page.getByLabel('Teléfono', { exact: true }).fill('111-1111');
		await page.getByLabel('Email', { exact: true }).fill(`alta${marca}@example.com`);
		await page.getByRole('button', { name: 'Crear contacto' }).click();
		await expect(page).toHaveURL(/\/contactos\/?$/);

		const [creado] = await filas<{ id: number; telefono: string; es_cliente: boolean }>(
			'SELECT id, telefono, es_cliente FROM contactos WHERE razon_social = $1',
			[razonSocial]
		);
		expect(creado).toMatchObject({ telefono: '111-1111', es_cliente: true });

		await abrir(page, `/contactos/${creado.id}`);
		await page.getByRole('button', { name: 'Editar', exact: true }).click();
		await page.getByLabel('Teléfono', { exact: true }).fill('222-2222');
		await page.getByLabel('Razón social').fill(`${razonSocial} editado`);
		await page.getByRole('button', { name: 'Guardar cambios' }).click();
		await expect(page.getByText('Contacto actualizado')).toBeVisible();

		await abrir(page, `/contactos/${creado.id}`);
		await expect(page.getByRole('heading', { name: `${razonSocial} editado` })).toBeVisible();
		const [editado] = await filas(
			'SELECT razon_social, telefono, email, es_cliente FROM contactos WHERE id = $1',
			[creado.id]
		);
		expect(editado).toEqual({
			razon_social: `${razonSocial} editado`,
			telefono: '222-2222',
			email: `alta${marca}@example.com`,
			es_cliente: true
		});
	});

	test('pedido: alta, cambio de cliente, edición de líneas y recibo', async ({ page }) => {
		await abrir(page, '/pedidos/crear');
		await elegir(page, 'Cliente', nombres.cliente);
		await page.getByRole('button', { name: /^Trabajo \/ servicio/ }).click();
		await page.getByTitle('Quitar línea').first().click();
		await page
			.getByPlaceholder('Trabajo, reparación u obra para el cliente')
			.fill('Guardados trabajo');
		await page.getByRole('textbox', { name: 'Precio unitario' }).fill('150');
		await page.getByRole('spinbutton', { name: 'Cantidad' }).fill('2');
		await page.getByLabel('Observaciones').fill('Observación inicial');
		await page.getByRole('button', { name: 'Crear Pedido' }).click();
		await expect(page).toHaveURL(/\/pedidos\/\d+$/);
		const pedidoId = idDeUrl(page);

		const leer = async () =>
			(
				await filas(
					`SELECT contacto_id, precio_total::float AS total, observaciones, factura,
						(SELECT sum(cantidad)::int FROM lineas_pedido WHERE pedido_id = p.id) AS unidades
					 FROM pedidos p WHERE id = $1`,
					[pedidoId]
				)
			)[0];
		expect(await leer()).toMatchObject({
			contacto_id: ids.cliente,
			total: 300,
			unidades: 2,
			observaciones: 'Observación inicial'
		});

		await abrir(page, `/pedidos/${pedidoId}`);
		await page.getByRole('button', { name: 'Editar', exact: true }).click();
		await elegir(page, 'Cliente', nombres.otroCliente);
		await page.getByLabel('Factura', { exact: true }).fill(`X-0001-${marca}`);
		await page.getByLabel('Observaciones').fill('Observación desde Editar');
		await page.getByRole('button', { name: 'Guardar cambios' }).click();
		await expect(page.getByText('Pedido actualizado')).toBeVisible();

		await abrir(page, `/pedidos/${pedidoId}`);
		await expect(page.getByText(nombres.otroCliente).first()).toBeVisible();
		await expect(page.getByText('Observación desde Editar').first()).toBeVisible();
		expect(await leer()).toMatchObject({
			contacto_id: ids.otroCliente,
			factura: `X-0001-${marca}`,
			observaciones: 'Observación desde Editar',
			total: 300
		});

		await abrir(page, `/pedidos/${pedidoId}/editar`);
		await page.getByRole('spinbutton', { name: 'Cantidad' }).fill('3');
		await page.getByLabel('Observaciones').fill('Observación desde productos');
		await page.getByRole('button', { name: 'Guardar cambios' }).click();
		await expect(page).toHaveURL(new RegExp(`/pedidos/${pedidoId}$`));
		await abrir(page, `/pedidos/${pedidoId}`);
		expect(await leer()).toMatchObject({
			contacto_id: ids.otroCliente,
			total: 450,
			unidades: 3,
			factura: `X-0001-${marca}`,
			observaciones: 'Observación desde productos'
		});

		await page.getByRole('link', { name: '+ Recibo' }).click();
		await expect(page).toHaveURL(/\/finanzas\/cobranzas\/nuevo\?/);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: '+ Efectivo' }).click();
		await page.getByLabel(/^Entra en/).selectOption(String(ids.caja));
		await page.getByLabel(/^Tipo de cambio/).fill('1000');
		await page.getByLabel(/^Importe \(\$\)/).fill('100000');
		await page.getByRole('button', { name: 'Registrar recibo' }).click();
		await expect(page).toHaveURL(/\/finanzas\/cobranzas\/\d+$/);
		const reciboId = idDeUrl(page);
		await abrir(page, `/finanzas/cobranzas/${reciboId}`);
		await expect(page.getByText(nombres.otroCliente).first()).toBeVisible();

		const [recibo] = await filas(
			`SELECT r.contacto_id, r.total::float AS total, r.moneda, p.pedido_id,
				p.monto::float AS monto, p.monto_aplicado::float AS aplicado
			 FROM recibos r JOIN pagos p ON p.recibo_id = r.id WHERE r.id = $1`,
			[reciboId]
		);
		expect(recibo).toEqual({
			contacto_id: ids.otroCliente,
			total: 100000,
			moneda: 'ARS',
			pedido_id: pedidoId,
			monto: 100000,
			aplicado: 100
		});
		await abrir(page, `/pedidos/${pedidoId}`);
		await expect(page.getByRole('link', { name: 'Ver recibo' })).toBeVisible();
	});

	test('compras: comprobante y pago a proveedor', async ({ page }) => {
		await abrir(page, '/finanzas/compras/nuevo');
		await elegir(page, 'Proveedor', nombres.proveedor);
		await page.getByLabel('P. venta').fill('3');
		await page.getByLabel('Número', { exact: true }).fill(marca);
		await page.getByLabel('Neto gravado').fill('1000');
		await page.getByRole('button', { name: 'Calcular IVA 21% sobre el neto' }).click();
		await elegir(page, 'Cuenta contable', nombres.cuenta);
		await page.getByLabel('Detalle').fill('Guardados comprobante');
		await page.getByRole('button', { name: 'Guardar', exact: true }).click();
		await expect(page).toHaveURL(/\/finanzas\/compras\/\d+$/);
		const comprobanteId = idDeUrl(page);
		await abrir(page, `/finanzas/compras/${comprobanteId}`);
		await expect(page.getByText('Guardados comprobante').first()).toBeVisible();

		const [comprobante] = await filas(
			`SELECT proveedor_id, punto_venta, numero, total::float AS total, iva_21::float AS iva
			 FROM comprobantes_compra WHERE id = $1`,
			[comprobanteId]
		);
		expect(comprobante).toEqual({
			proveedor_id: ids.proveedor,
			punto_venta: 3,
			numero: Number(marca),
			total: 1210,
			iva: 210
		});
		expect(
			await filas(
				`SELECT cuenta_contable_id, importe::float AS importe
				 FROM comprobante_compra_cuentas WHERE comprobante_id = $1`,
				[comprobanteId]
			)
		).toEqual([{ cuenta_contable_id: ids.cuenta, importe: 1000 }]);

		await abrir(page, '/finanzas/pagos/nueva');
		await elegir(page, 'Proveedor', nombres.proveedor);
		await page.getByRole('checkbox', { name: /^Pagar / }).check();
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: '+ Efectivo' }).click();
		await page.getByLabel(/^Sale de/).selectOption(String(ids.caja));
		await page.getByRole('button', { name: 'Registrar pago' }).click();
		await expect(page).toHaveURL(/\/finanzas\/pagos\/\d+$/);
		const ordenPagoId = idDeUrl(page);
		await abrir(page, `/finanzas/pagos/${ordenPagoId}`);
		await expect(page.getByText(nombres.proveedor).first()).toBeVisible();

		const [pago] = await filas(
			`SELECT o.proveedor_id, o.total::float AS total, i.comprobante_id, i.importe::float AS imputado
			 FROM ordenes_pago o JOIN orden_pago_imputaciones i ON i.orden_pago_id = o.id
			 WHERE o.id = $1`,
			[ordenPagoId]
		);
		expect(pago).toEqual({
			proveedor_id: ids.proveedor,
			total: 1210,
			comprobante_id: comprobanteId,
			imputado: 1210
		});
	});

	test('orden de compra con recepción parcial y total', async ({ page }) => {
		await abrir(page, '/compras/nueva');
		await elegir(page, 'Proveedor', nombres.proveedor);
		await page.getByRole('combobox', { name: 'Agregar insumo' }).fill(nombres.insumo);
		await page.getByRole('option', { name: nombres.insumo }).click();
		await page.getByRole('textbox', { name: 'Cantidad', exact: true }).fill('10');
		await page.getByRole('textbox', { name: 'Precio unitario' }).fill('5');
		await page.getByRole('button', { name: 'Crear orden' }).click();
		await expect(page).toHaveURL(/\/compras\/\d+$/);
		const ordenId = idDeUrl(page);

		const leer = async () =>
			(
				await filas(
					`SELECT o.proveedor_id, o.estado, o.total::float AS total,
						l.cantidad::float AS pedida, l.cantidad_recibida::float AS recibida,
						(SELECT count(*)::int FROM recepciones_compra WHERE orden_compra_id = o.id) AS recepciones,
						(SELECT coalesce(sum(cantidad), 0)::float FROM movimientos_insumos WHERE insumo_id = l.insumo_id) AS ingresado
					 FROM ordenes_compra o JOIN orden_compra_lineas l ON l.orden_compra_id = o.id
					 WHERE o.id = $1`,
					[ordenId]
				)
			)[0];
		expect(await leer()).toMatchObject({
			proveedor_id: ids.proveedor,
			estado: 'borrador',
			total: 50,
			pedida: 10,
			recibida: 0
		});

		async function recibir(cantidad: string, remito: string) {
			await abrir(page, `/compras/${ordenId}`);
			await page.getByRole('button', { name: 'Registrar recepción' }).click();
			const dialogo = page.getByRole('dialog');
			await dialogo.getByLabel('Remito').fill(remito);
			await dialogo.getByLabel(/^Recibió/).selectOption(String(ids.empleado));
			await dialogo.getByLabel(`Cantidad recibida de ${nombres.insumo}`).fill(cantidad);
			await dialogo.getByRole('button', { name: 'Registrar', exact: true }).click();
			await expect(page.getByText('Recepción registrada')).toBeVisible();
			await abrir(page, `/compras/${ordenId}`);
			await expect(page.getByText(remito)).toBeVisible();
		}

		await recibir('4', `R1-${marca}`);
		expect(await leer()).toMatchObject({
			estado: 'parcial',
			recibida: 4,
			recepciones: 1,
			ingresado: 4
		});
		await recibir('6', `R2-${marca}`);
		expect(await leer()).toMatchObject({
			estado: 'recibida',
			recibida: 10,
			recepciones: 2,
			ingresado: 10
		});
	});
});
