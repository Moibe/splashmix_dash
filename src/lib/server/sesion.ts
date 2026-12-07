// Las rutas /api solo atienden a usuarios con sesión en el Firebase de la app: el navegador manda
// 'Authorization: Bearer <token de Firebase>' y aquí se verifica con las llaves públicas de Google.
import { error } from '@sveltejs/kit';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { ADMIN_EMAILS, FIREBASE_PROJECT_ID, LIMITE_POR_MINUTO } from './config';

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

// Solicitudes por minuto de una misma clave (un uid, o una IP en las rutas que atienden sin sesión).
export function limitar(clave: string) {
	const ahora = Date.now();
	const ventana = (ventanas.get(clave) || []).filter((t) => ahora - t < 60_000);
	if (ventana.length >= LIMITE_POR_MINUTO()) {
		error(429, { message: 'Demasiadas solicitudes, espera un momento', motivo: 'limite' });
	}
	ventana.push(ahora);
	ventanas.set(clave, ventana);
}

// Que la memoria no crezca con claves que ya no piden nada.
setInterval(() => {
	const ahora = Date.now();
	for (const [clave, ventana] of ventanas) {
		if (!ventana.some((t) => ahora - t < 60_000)) ventanas.delete(clave);
	}
}, 10 * 60_000).unref();

export type Usuario = {
	uid: string;
	email: string | null;
	emailVerificado: boolean;
	// Sesión anónima de Firebase: quien usa las imágenes gratis sin haber iniciado sesión con Google.
	anonimo: boolean;
};

// El usuario que viene firmado en el token. Una sesión anónima no trae correo: la puede sacar
// cualquiera sin nada (basta la clave web de Firebase, que es pública).
function usuarioDe(datos: JWTPayload & { sub: string }): Usuario {
	const anonimo = (datos.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider === 'anonymous';
	return {
		uid: datos.sub,
		email: !anonimo && typeof datos.email === 'string' ? datos.email : null,
		emailVerificado: !anonimo && datos.email_verified === true,
		anonimo
	};
}

// Para el inicio de cada ruta /api: exige sesión válida y aplica el límite por usuario.
// Devuelve el uid y el correo que vienen firmados en el token (no los que diga el cuerpo de la petición).
// Las sesiones anónimas solo entran a las rutas que lo piden con { anonimo: true }; a las demás
// (FaceID, compra, administración) se les contesta que inicien sesión con Google.
export async function exigirUsuario(request: Request, { anonimo = false } = {}): Promise<Usuario> {
	const cabecera = request.headers.get('authorization') || '';
	if (!cabecera.startsWith('Bearer ')) {
		error(401, { message: 'Falta el token de sesión', motivo: 'sesion' });
	}
	let usuario: Usuario;
	try {
		usuario = usuarioDe(await verificarToken(cabecera.slice(7).trim()));
	} catch {
		error(401, { message: 'Sesión inválida o vencida', motivo: 'sesion' });
	}
	if (usuario.anonimo && !anonimo) {
		error(403, { message: 'Inicia sesión con Google para usar esta función', motivo: 'cuenta' });
	}
	limitar(usuario.uid);
	return usuario;
}

// Para las rutas que también atienden sin sesión (/api/gratis): el usuario si mandó un token válido,
// null si no mandó o no sirve. No aplica el límite por minuto: eso lo decide la ruta.
export async function usuarioOpcional(request: Request): Promise<Usuario | null> {
	const cabecera = request.headers.get('authorization') || '';
	if (!cabecera.startsWith('Bearer ')) return null;
	try {
		return usuarioDe(await verificarToken(cabecera.slice(7).trim()));
	} catch {
		return null;
	}
}

// Administrador = su correo, verificado por Google, está en ADMIN_EMAILS del .env del servidor.
export function esAdmin(usuario: { email: string | null; emailVerificado: boolean }): boolean {
	return Boolean(usuario.email && usuario.emailVerificado && ADMIN_EMAILS().includes(usuario.email.toLowerCase()));
}

// Para las rutas /api/admin: sesión válida y además ser administrador.
export async function exigirAdmin(request: Request) {
	const usuario = await exigirUsuario(request);
	if (!esAdmin(usuario)) {
		error(403, { message: 'Esta sección es solo para administradores', motivo: 'admin' });
	}
	return usuario;
}

export async function exigirSesion(request: Request, opciones?: { anonimo?: boolean }): Promise<string> {
	return (await exigirUsuario(request, opciones)).uid;
}
