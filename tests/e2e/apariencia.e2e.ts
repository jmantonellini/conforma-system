import { expect, test } from '@playwright/test';

test.describe('apariencia', () => {
	test.skip(!process.env.TEST_DATABASE_URL, 'requires an isolated TEST_DATABASE_URL');

	test('el color de empresa se guarda, se aplica en claro y oscuro y se puede quitar', async ({
		context,
		page,
		baseURL
	}, info) => {
		await context.addCookies([{ name: 'session', value: 'e2e-test-session', url: baseURL! }]);
		const primario = () =>
			page.evaluate(() =>
				getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim()
			);
		const tema = (valor: string) =>
			page.evaluate((v) => (document.documentElement.dataset.theme = v), valor);
		await page.goto('/configuracion/empresa', { waitUntil: 'networkidle' });
		const original = await primario();

		await page.locator('input[type="color"]').fill('#ffee00');
		await page.getByRole('button', { name: 'Guardar color' }).click();
		await expect(page.getByRole('button', { name: 'Volver al original' })).toBeVisible();
		await page.reload({ waitUntil: 'networkidle' });
		const claro = await primario();
		expect(claro).toMatch(/^#[0-9a-f]{6}$/);
		await page.screenshot({ path: info.outputPath('claro.png'), fullPage: true });
		await tema('dark');
		expect(await primario()).toMatch(/^#[0-9a-f]{6}$/);
		expect(await primario()).not.toBe(claro);
		await page.screenshot({ path: info.outputPath('oscuro.png'), fullPage: true });
		await tema('light');

		await page.getByRole('button', { name: 'Volver al original' }).click();
		await expect(page.getByRole('button', { name: 'Volver al original' })).toBeHidden();
		await expect.poll(primario).toBe(original);
	});
});
