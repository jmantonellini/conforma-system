import { describe, expect, it } from 'vitest';
import { movimientosPersonal, porDepartamento, porMotivo, type FilaPersonal } from './movimientos';

const MARZO = { desde: '2026-03-01', hasta: '2026-03-31' };
let id = 0;
const fila = (cambios: Partial<FilaPersonal> = {}): FilaPersonal => ({
	id: ++id,
	empleado: `Empleado ${id}`,
	departamento: 'Operaciones',
	puesto: null,
	ingreso: '2025-01-10',
	baja: null,
	motivo: null,
	activo: true,
	...cambios
});
const baja = (dia: string | null, motivo: string | null = null) =>
	fila({ baja: dia, motivo, activo: false });

describe('altas y bajas', () => {
	it('cuenta los bordes del período y nada más', () => {
		const personal = [
			fila({ ingreso: '2026-03-01' }),
			fila({ ingreso: '2026-03-31' }),
			fila({ ingreso: '2026-04-01' }),
			baja('2026-02-28'),
			baja('2026-03-01'),
			baja('2026-03-31')
		];
		const { altas, bajas, plantel } = movimientosPersonal(personal, MARZO);
		expect([altas.length, bajas.length, plantel]).toEqual([2, 2, 2]);
	});

	it('quien se fue después sigue contando en un período anterior', () => {
		const personal = [baja('2026-05-10'), fila()];
		expect(movimientosPersonal(personal, MARZO)).toMatchObject({ plantel: 2, rotacion: 0 });
	});

	it('sin fechas usa lo que se sabe hoy', () => {
		const personal = [fila({ ingreso: null }), baja(null)];
		const resultado = movimientosPersonal(personal, MARZO);
		expect(resultado.plantel).toBe(1);
		expect(resultado.bajas).toEqual([]);
	});

	it('la rotación es sobre el plantel promedio y no divide por cero', () => {
		const personal = [fila(), fila(), fila(), baja('2026-03-10')];
		expect(movimientosPersonal(personal, MARZO).rotacion).toBeCloseTo(1 / 3.5);
		expect(movimientosPersonal([], MARZO).rotacion).toBeNull();
	});

	it('agrupa por departamento y por motivo', () => {
		const personal = [
			fila(),
			fila({ departamento: null, ingreso: '2026-03-05' }),
			baja('2026-03-10', 'Renuncia'),
			baja('2026-03-11', 'Renuncia'),
			baja('2026-03-12'),
			fila({ departamento: 'Cerrado', baja: '2025-02-01', activo: false })
		];
		expect(porDepartamento(personal, MARZO)).toEqual([
			{ departamento: 'Operaciones', plantel: 1, altas: 0, bajas: 3 },
			{ departamento: 'Sin departamento', plantel: 1, altas: 1, bajas: 0 }
		]);
		expect(porMotivo(movimientosPersonal(personal, MARZO).bajas)).toEqual([
			{ motivo: 'Renuncia', bajas: 2 },
			{ motivo: 'Sin indicar', bajas: 1 }
		]);
	});
});
