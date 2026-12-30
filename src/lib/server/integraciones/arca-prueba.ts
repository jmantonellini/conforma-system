import forge from 'node-forge';

let ca: forge.pki.rsa.KeyPair | null = null;

export function emitirCertificadoDePrueba(
	csr: string,
	{ emisor = 'Computadores', dias = 730 }: { emisor?: string; dias?: number } = {}
) {
	ca ??= forge.pki.rsa.generateKeyPair(1024);
	const pedido = forge.pki.certificationRequestFromPem(csr);
	const certificado = forge.pki.createCertificate();
	certificado.publicKey = pedido.publicKey!;
	certificado.serialNumber = '01';
	certificado.validity.notBefore = new Date(Date.now() - 800 * 86_400_000);
	certificado.validity.notAfter = new Date(Date.now() + dias * 86_400_000);
	certificado.setSubject(
		pedido.subject.attributes.filter(({ name }) =>
			/^(cn|commonName|serialNumber)$/.test(name ?? '')
		)
	);
	certificado.setIssuer([
		{ name: 'commonName', value: emisor },
		{ name: 'organizationName', value: 'AFIP' },
		{ name: 'countryName', value: 'AR' }
	]);
	certificado.sign(ca.privateKey, forge.md.sha256.create());
	return forge.pki.certificateToPem(certificado);
}
