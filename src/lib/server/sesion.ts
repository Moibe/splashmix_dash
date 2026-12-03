// Las rutas /api solo atienden a usuarios con sesión en el Firebase de la app: el navegador manda
// 'Authorization: Bearer <token de Firebase>' y aquí se verifica con las llaves públicas de Google.
import { error } from '@sveltejs/kit';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { FIREBASE_PROJECT_ID, LIMITE_POR_MINUTO } from './config';

const LLAVES = createRemoteJWKSet(
	new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

export async function verificarToken(token: string): Promise<JWTPayload & { sub: string }> {
	const proyecto = FIREBASE_PROJECT_ID();
	const { payload } = await jwtVerify(token, LLAVES, {
		audience: proyecto,
		issuer: `https://securetoken.google.com/${proyecto}`,
		algorithms: ['RS256'],
		clockTolerance: 10
	});
	if (!payload.sub) throw new Error('Token sin usuario');
	return payload as JWTPayload & { sub: string };
}

const ventanas = new Map<string, number[]>();

function limitar(uid: string) {
	const ahora = Date.now();
	const ventana = (ventanas.get(uid) || []).filter((t) => ahora - t < 60_000);
	if (ventana.length >= LIMITE_POR_MINUTO()) {
		error(429, { message: 'Demasiadas solicitudes, espera un momento', motivo: 'limite' });
	}
	ventana.push(ahora);
	ventanas.set(uid, ventana);
}

// Para el inicio de cada ruta /api: exige sesión válida y aplica el límite por usuario.
// Devuelve el uid y el correo que vienen firmados en el token (no los que diga el cuerpo de la petición).
export async function exigirUsuario(request: Request): Promise<{ uid: string; email: string | null }> {
	const cabecera = request.headers.get('authorization') || '';
	if (!cabecera.startsWith('Bearer ')) {
		error(401, { message: 'Falta el token de sesión', motivo: 'sesion' });
	}
	let datos: JWTPayload & { sub: string };
	try {
		datos = await verificarToken(cabecera.slice(7).trim());
	} catch {
		error(401, { message: 'Sesión inválida o vencida', motivo: 'sesion' });
	}
	limitar(datos.sub);
	return { uid: datos.sub, email: typeof datos.email === 'string' ? datos.email : null };
}

export async function exigirSesion(request: Request): Promise<string> {
	return (await exigirUsuario(request)).uid;
}
