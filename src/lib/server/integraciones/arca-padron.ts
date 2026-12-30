import { provincias } from '#lib/ui/direcciones.ts';
import { esCuitValido } from '#lib/utils/cuit.ts';
import { clientePadron } from './arca';

type DatosContactoARCA = {
	razon_social?: string;
	nombre?: string;
	apellido?: string;
	telefono?: string;
	email?: string;
	pais?: string;
	provincia?: string;
	ciudad?: string;
	codigo_postal?: string;
	calle?: string;
	numero?: string;
	piso?: string;
	departamento?: string;
};

function normalizarTexto(valor: string): string {
	return valor
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
}

function obtenerProvincia(nombre?: string): string | undefined {
	if (!nombre) return undefined;

	const normalizado = normalizarTexto(nombre);
	if (['capitalfederal', 'ciudadautonomadebuenosaires'].includes(normalizado)) return 'CABA';

	return provincias.find((provincia) => normalizarTexto(provincia) === normalizado);
}

function obtenerDomicilioFiscal(domicilios: unknown): Record<string, unknown> | undefined {
	const lista = Array.isArray(domicilios) ? domicilios : domicilios ? [domicilios] : [];
	const direcciones = lista.filter(
		(domicilio): domicilio is Record<string, unknown> =>
			typeof domicilio === 'object' && domicilio !== null
	);

	return (
		direcciones.find((domicilio) =>
			String(domicilio.tipoDomicilio ?? '')
				.toLowerCase()
				.includes('fiscal')
		) ?? direcciones[0]
	);
}

function textoOpcional(valor: unknown): string | undefined {
	switch (typeof valor) {
		case 'string':
			return valor.trim() || undefined;
		case 'number':
			return String(valor);
		default:
			return undefined;
	}
	return undefined;
}

export async function consultarCuitARCA(cuit: string): Promise<DatosContactoARCA | null> {
	if (!esCuitValido(cuit)) throw new Error('El CUIT ingresado no es válido.');
	const arca = await clientePadron();
	const resultado = await arca.registerScopeThirteenService.getTaxpayerDetails(Number(cuit));
	const persona = resultado?.datosGenerales as Record<string, unknown> | undefined;
	if (!persona) return null;

	const domicilio = obtenerDomicilioFiscal(persona.domicilio);
	const nombre = textoOpcional(persona.nombre);
	const apellido = textoOpcional(persona.apellido);
	const telefono =
		textoOpcional(persona.telefono) ||
		textoOpcional(persona.telefonoContacto) ||
		textoOpcional(domicilio?.telefono);
	const email =
		textoOpcional(persona.email) ||
		textoOpcional(persona.correoElectronico) ||
		textoOpcional(persona.emailContacto) ||
		textoOpcional(domicilio?.email);
	const razonSocial =
		textoOpcional(persona.razonSocial) || [nombre, apellido].filter(Boolean).join(' ');

	return {
		razon_social: razonSocial || undefined,
		nombre,
		apellido,
		telefono,
		email,
		pais: domicilio ? 'Argentina' : undefined,
		provincia: obtenerProvincia(textoOpcional(domicilio?.descripcionProvincia)),
		ciudad: textoOpcional(domicilio?.localidad),
		codigo_postal: textoOpcional(domicilio?.codigoPostal),
		calle: textoOpcional(domicilio?.calle) || textoOpcional(domicilio?.direccion),
		numero: textoOpcional(domicilio?.numero),
		piso: textoOpcional(domicilio?.piso),
		departamento:
			textoOpcional(domicilio?.oficinaDptoLocal) || textoOpcional(domicilio?.datoAdicional)
	};
}
