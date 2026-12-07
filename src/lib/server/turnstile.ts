// Turnstile de Cloudflare: el widget de la página entrega un token de un solo uso y aquí se le pregunta
// a Cloudflare, con la llave secreta, si es bueno. No importa nada de la app (ni el .env): la llave
// llega como parámetro, para poder probarlo solo.
const URL_VERIFICAR = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const ESPERA_MS = 8000;

// 'sin-respuesta' = no se pudo saber (Cloudflare caído o lento, o la llave secreta mal puesta): quien
// llama decide; en esta app se deja pasar, para que una falla ajena al visitante no le quite el servicio.
export type Veredicto = 'ok' | 'rechazado' | 'sin-respuesta';

// Los códigos de error que hablan del token del visitante; cualquier otro es problema nuestro o de Cloudflare.
const DEL_TOKEN = new Set(['invalid-input-response', 'missing-input-response', 'timeout-or-duplicate']);

let problema: string | null = null;

/** El último problema que no fue culpa de un visitante (o null si la última verificación sí se pudo hacer). */
export const ultimoProblema = () => problema;

function sinRespuesta(que: string): Veredicto {
	problema = `${que} (${new Date().toISOString()})`;
	console.warn(`[turnstile] no se pudo verificar: ${que}`);
	return 'sin-respuesta';
}

export async function verificarToken(secreta: string, token: string, ip: string, pedir: typeof fetch = fetch): Promise<Veredicto> {
	const cuerpo = new URLSearchParams({ secret: secreta, response: token });
	// Solo una IPv4 completa: de una IPv6 la app guarda el prefijo, que a Cloudflare no le sirve.
	if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) cuerpo.set('remoteip', ip);
	let datos: { success?: boolean; 'error-codes'?: string[] };
	try {
		const res = await pedir(URL_VERIFICAR, { method: 'POST', body: cuerpo, signal: AbortSignal.timeout(ESPERA_MS) });
		if (!res.ok) return sinRespuesta(`Cloudflare respondió HTTP ${res.status}`);
		datos = await res.json();
	} catch (e) {
		return sinRespuesta(`Cloudflare no contestó: ${(e as Error).name}`);
	}
	if (datos?.success === true) {
		problema = null;
		return 'ok';
	}
	const codigos = Array.isArray(datos?.['error-codes']) ? datos['error-codes'] : [];
	if (codigos.length > 0 && codigos.every((c) => DEL_TOKEN.has(c))) {
		problema = null;
		return 'rechazado';
	}
	return sinRespuesta(`Cloudflare no aceptó la consulta: ${codigos.join(', ') || 'sin código'}`);
}
