// La verificación anti-robots de las imágenes gratis sin cuenta: antes de su primera imagen, el
// navegador del visitante pasa el Turnstile de Cloudflare (turnstile.ts) y queda anotado (gratis.ts);
// las rutas que gastan (generar, clasificar, estilos) no atienden a una sesión anónima que no ha pasado.
// Está activa con las dos llaves en el .env y el interruptor de /admin → «Banderas» encendido.
// Quien entra con Google nunca la ve.
import { error } from '@sveltejs/kit';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { TURNSTILE_SECRET_KEY, TURNSTILE_SITE_KEY } from './config';
import type * as schema from './db/schema';
import { anotarReto, leerReto, pasoReto } from './gratis';
import { verificarToken } from './turnstile';

type Base = BetterSQLite3Database<typeof schema>;

export const hayLlavesReto = () => Boolean(TURNSTILE_SITE_KEY() && TURNSTILE_SECRET_KEY());

export const retoActivo = (db: Base) => hayLlavesReto() && leerReto(db).encendido;

/** Para /api/gratis: lo que la página necesita para pasar la verificación, o null si no le toca. */
export function retoPara(db: Base, uid: string | null): { siteKey: string } | null {
	if (!retoActivo(db) || (uid && pasoReto(db, uid))) return null;
	return { siteKey: TURNSTILE_SITE_KEY() };
}

/** Responde 403 (motivo 'reto') a la sesión anónima que no ha pasado la verificación. */
export function exigirReto(db: Base, uid: string) {
	if (retoActivo(db) && !pasoReto(db, uid)) {
		error(403, { message: 'Falta comprobar que no eres un robot', motivo: 'reto' });
	}
}

/**
 * Revisa con Cloudflare el token del widget y anota al visitante. Responde 403 si Cloudflare lo
 * rechaza; si Cloudflare no contesta, se le deja pasar (quedan los topes de siempre).
 */
export async function pasarReto(db: Base, uid: string, ip: string, token: unknown) {
	if (!retoActivo(db) || pasoReto(db, uid)) return;
	if (typeof token !== 'string' || !token || token.length > 2048) {
		error(400, { message: 'Falta el token de la verificación', motivo: 'formato' });
	}
	const veredicto = await verificarToken(TURNSTILE_SECRET_KEY(), token, ip);
	if (veredicto === 'rechazado') {
		error(403, { message: 'No se pudo comprobar que no eres un robot', motivo: 'reto' });
	}
	if (!pasoReto(db, uid)) anotarReto(db, uid, ip, veredicto);
}
