import { toast } from '#lib/ui/toast.svelte.ts';
import { mensajeError } from '#lib/utils/errores.ts';

export type Enviable = { submit: () => Promise<boolean>; element: HTMLFormElement };
type Exito = string | (() => string);
type Fallo = string | ((causa: unknown) => string);

const textoError = (causa: unknown, error: Fallo) =>
	typeof error === 'function' ? error(causa) : mensajeError(causa, error);

const avisarExito = (exito?: Exito) => {
	if (exito) toast.success(typeof exito === 'function' ? exito() : exito);
};

export async function intentar(
	{
		error,
		exito,
		pendiente
	}: { error: Fallo; exito?: Exito; pendiente?: (activo: boolean) => void },
	accion: () => unknown
) {
	pendiente?.(true);
	try {
		await accion();
		avisarExito(exito);
		return true;
	} catch (causa) {
		toast.error(textoError(causa, error));
		return false;
	} finally {
		pendiente?.(false);
	}
}

export function alEnviar<F extends { submit: () => Promise<boolean> }>({
	exito,
	invalido,
	error,
	despues
}: {
	exito?: Exito;
	invalido?: string;
	error?: Fallo;
	despues?: (formulario: F) => unknown;
}) {
	return async (formulario: F) => {
		try {
			if (!(await formulario.submit())) {
				if (invalido) toast.error(invalido);
				return;
			}
			avisarExito(exito);
			await despues?.(formulario);
		} catch (causa) {
			if (!error) throw causa;
			toast.error(textoError(causa, error));
		}
	};
}
