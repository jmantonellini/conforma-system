import * as v from 'valibot';

const pem = v.pipe(v.string(), v.trim(), v.maxLength(20_000, 'El archivo es demasiado grande'));

export const CertificadoSchema = v.object({
	certificado: v.pipe(pem, v.nonEmpty('Elegí el certificado')),
	clave: v.optional(pem, '')
});
