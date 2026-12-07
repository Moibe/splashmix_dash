// Imágenes gratis para quien usa la app sin cuenta (sesión anónima de Firebase). Tres topes, que se
// revisan aquí antes de gastar GPU:
// - por visitante: GRATIS_POR_VISITANTE imágenes de por vida (las de su uid anónimo);
// - por conexión: GRATIS_POR_IP_AL_DIA al día, para que borrar la sesión y volver no regale más;
// - para todos juntos: el tope diario que fija un administrador en /admin → «Banderas» (0 = apagado).
// Los días van de medianoche a medianoche en la Ciudad de México.
// Las consultas a OpenAI (clasificar y estilos) de quien no tiene cuenta también tienen tope: cuestan,
// y una sesión anónima la puede sacar cualquiera sin nada.
// Las funciones reciben la base como parámetro para poder probarlas con una base en memoria.
import { error } from '@sveltejs/kit';
import { and, count, countDistinct, eq, gte, inArray, or, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './db/schema';
import { ajuste, creacion, usoGratis } from './db/schema';

type Base = BetterSQLite3Database<typeof schema>;

export const GRATIS_POR_VISITANTE = 3;
export const GRATIS_POR_IP_AL_DIA = 3;
export const TOPE_DIARIO_POR_OMISION = 100;
export const TOPE_DIARIO_MAXIMO = 10_000;
// Consultas a OpenAI de quien no tiene cuenta: por visitante (de por vida), por conexión al día y, para
// todos juntos, tantas veces el tope diario de imágenes. Cada imagen hace dos (clasificar y estilos).
const CONSULTAS_POR_VISITANTE = 12;
const CONSULTAS_POR_IP_AL_DIA = 30;
const CONSULTAS_POR_IMAGEN_DEL_TOPE = 10;
// Filas que puede anotar un visitante en la bitácora de generaciones: sus imágenes y algunos errores.
const REGISTROS_POR_VISITANTE = 10;
// Una imagen en curso aparta su lugar; si el proceso se cae a media generación, el lugar se libera solo.
const PENDIENTE_VIGENTE_S = 5 * 60;
const CLAVE_TOPE = 'gratis.tope_diario';

export type MotivoGratis = 'gratis_agotado' | 'gratis_hoy' | 'gratis_capacidad';

// Lo que dice el servidor; la página muestra su propio texto según el motivo.
const MENSAJES: Record<MotivoGratis, string> = {
	gratis_agotado: `Ya usaste tus ${GRATIS_POR_VISITANTE} imágenes gratis. Inicia sesión con Google para seguir creando.`,
	gratis_hoy: 'Por hoy se terminaron las imágenes gratis. Inicia sesión con Google para seguir creando.',
	gratis_capacidad: 'Estamos al máximo de capacidad. Inicia sesión para seguir creando.'
};

export function rechazarGratis(motivo: MotivoGratis): never {
	error(429, { message: MENSAJES[motivo], motivo });
}

const formatoDia = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'America/Mexico_City',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** La fecha en la Ciudad de México, AAAA-MM-DD. */
export function diaEnMexico(fecha = new Date()): string {
	const p = Object.fromEntries(formatoDia.formatToParts(fecha).map((x) => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day}`;
}

/**
 * La conexión de un visitante: una IPv4 tal cual y, de una IPv6, su prefijo /64, que es lo que suele
 * tener una casa o un celular (dentro de él se pueden estrenar direcciones a voluntad).
 */
export function claveIp(ip: string): string {
	let s = ip.trim().toLowerCase().split('%')[0];
	if (s.startsWith('::ffff:') && s.includes('.')) s = s.slice(7);
	if (!s.includes(':')) return s.slice(0, 45) || 'desconocida';
	const partes = s.split('::');
	const cabeza = partes[0] ? partes[0].split(':') : [];
	const cola = partes.length > 1 && partes[1] ? partes[1].split(':') : [];
	const relleno = partes.length > 1 ? Math.max(0, 8 - cabeza.length - cola.length) : 0;
	const grupos = [...cabeza, ...Array<string>(relleno).fill('0'), ...cola];
	const prefijo = grupos.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16));
	while (prefijo.length < 4) prefijo.push('0');
	return `${prefijo.join(':')}::/64`;
}

/**
 * La IP de quien hace la petición. En el droplet la app solo escucha en 127.0.0.1 y nginx le manda
 * X-Real-IP = $remote_addr (nx-routes, splashmix.ink), que reemplaza la que trajera el visitante.
 * Si algún día se pone otro proxy enfrente (Cloudflare), aquí hay que leer la cabecera de ese proxy.
 */
export function ipDe(event: { request: Request; getClientAddress: () => string }): string {
	let ip = event.request.headers.get('x-real-ip')?.trim() || '';
	if (!ip) {
		try {
			ip = event.getClientAddress();
		} catch {
			ip = '';
		}
	}
	return claveIp(ip);
}

/** El tope diario para todos juntos y si un administrador ya lo fijó (si no, vale el de omisión). */
export function leerTope(db: Base): { tope: number; fijado: boolean } {
	const fila = db.select({ valor: ajuste.valor }).from(ajuste).where(eq(ajuste.clave, CLAVE_TOPE)).get();
	const n = Number(fila?.valor);
	if (fila && Number.isInteger(n) && n >= 0) return { tope: Math.min(n, TOPE_DIARIO_MAXIMO), fijado: true };
	return { tope: TOPE_DIARIO_POR_OMISION, fijado: false };
}

export function fijarTope(db: Base, tope: number, quien: string | null) {
	const valores = { valor: String(tope), quien, updatedAt: new Date() };
	db.insert(ajuste)
		.values({ clave: CLAVE_TOPE, ...valores })
		.onConflictDoUpdate({ target: ajuste.clave, set: valores })
		.run();
}

// Lo que cuenta contra los topes: lo que salió bien y lo que se está generando ahora mismo.
function vigente(fecha: Date): SQL | undefined {
	return or(
		eq(usoGratis.estado, 'ok'),
		and(eq(usoGratis.estado, 'pendiente'), gte(usoGratis.createdAt, new Date(fecha.getTime() - PENDIENTE_VIGENTE_S * 1000)))
	);
}

function contar(db: Base, ...condiciones: (SQL | undefined)[]): number {
	return db.select({ n: count() }).from(usoGratis).where(and(...condiciones)).get()?.n ?? 0;
}

const esImagen = eq(usoGratis.tarea, 'generar');
const esConsulta = inArray(usoGratis.tarea, ['clasificar', 'estilos']);

export type Cupo = {
	activo: boolean; // false = el tope diario está en 0: sin cuenta no se genera nada
	porVisitante: number;
	usadas: number; // las que ya usó este visitante (0 si todavía no tiene sesión)
	quedan: number; // las que puede crear ahora mismo
	motivo: Exclude<MotivoGratis, 'gratis_capacidad'> | null; // por qué quedan = 0
};

/** Cuántas imágenes gratis le quedan a un visitante (uid anónimo, o null si aún no tiene sesión). */
export function cupoDe(db: Base, uid: string | null, ip: string, fecha = new Date()): Cupo {
	const { tope } = leerTope(db);
	const dia = eq(usoGratis.dia, diaEnMexico(fecha));
	const usadas = uid ? contar(db, esImagen, eq(usoGratis.uid, uid), vigente(fecha)) : 0;
	const deLaIp = contar(db, esImagen, dia, eq(usoGratis.ip, ip), vigente(fecha));
	const deTodos = contar(db, esImagen, dia, vigente(fecha));
	const propias = Math.max(0, GRATIS_POR_VISITANTE - usadas);
	const hoy = Math.max(0, Math.min(GRATIS_POR_IP_AL_DIA - deLaIp, tope - deTodos));
	const quedan = Math.min(propias, hoy);
	return {
		activo: tope > 0,
		porVisitante: GRATIS_POR_VISITANTE,
		usadas,
		quedan,
		motivo: quedan > 0 ? null : propias === 0 ? 'gratis_agotado' : 'gratis_hoy'
	};
}

/**
 * Aparta una imagen gratis antes de llamar al Space y devuelve el id con que se cierra, o responde 429
 * si no hay. Todo es síncrono: entre contar y apartar no corre otra petición, así que dos clics al
 * mismo tiempo no se brincan los topes.
 */
export function apartarImagen(db: Base, uid: string, ip: string, fecha = new Date()): number {
	const cupo = cupoDe(db, uid, ip, fecha);
	if (cupo.quedan <= 0) rechazarGratis(cupo.motivo ?? 'gratis_hoy');
	const fila = db
		.insert(usoGratis)
		.values({ uid, ip, tarea: 'generar', estado: 'pendiente', dia: diaEnMexico(fecha), createdAt: fecha })
		.returning({ id: usoGratis.id })
		.get();
	return fila.id;
}

/** Cierra una imagen apartada. Solo 'ok' sigue contando; nunca lanza. */
export function cerrarImagen(db: Base, id: number, estado: 'ok' | 'cuota' | 'error') {
	try {
		db.update(usoGratis).set({ estado }).where(eq(usoGratis.id, id)).run();
	} catch (e) {
		console.warn('[gratis] no se pudo cerrar la imagen apartada:', (e as Error).message);
	}
}

/** Anota una consulta a OpenAI de un visitante sin cuenta, o responde 429 si ya pasó algún tope. */
export function anotarConsulta(db: Base, uid: string, ip: string, tarea: 'clasificar' | 'estilos', fecha = new Date()) {
	const { tope } = leerTope(db);
	const dia = diaEnMexico(fecha);
	if (
		tope === 0 ||
		contar(db, esConsulta, eq(usoGratis.uid, uid)) >= CONSULTAS_POR_VISITANTE ||
		contar(db, esConsulta, eq(usoGratis.dia, dia), eq(usoGratis.ip, ip)) >= CONSULTAS_POR_IP_AL_DIA ||
		contar(db, esConsulta, eq(usoGratis.dia, dia)) >= tope * CONSULTAS_POR_IMAGEN_DEL_TOPE
	) {
		error(429, { message: 'Se terminaron las consultas gratis', motivo: 'gratis_hoy' });
	}
	db.insert(usoGratis).values({ uid, ip, tarea, estado: 'ok', dia, createdAt: fecha }).run();
}

/** Para /api/registrar: un visitante sin cuenta solo anota unas cuantas filas en la bitácora. */
export function limitarRegistros(db: Base, uid: string) {
	const n = db.select({ n: count() }).from(creacion).where(eq(creacion.uid, uid)).get()?.n ?? 0;
	if (n >= REGISTROS_POR_VISITANTE) {
		error(429, { message: 'Este visitante ya no puede anotar más en la bitácora', motivo: 'limite' });
	}
}

/** Para /admin: las imágenes gratis de hoy, de cuántas conexiones y visitantes, y el tope. */
export function hoyGratis(db: Base, fecha = new Date()) {
	const dia = diaEnMexico(fecha);
	const fila = db
		.select({ imagenes: count(), conexiones: countDistinct(usoGratis.ip), visitantes: countDistinct(usoGratis.uid) })
		.from(usoGratis)
		.where(and(esImagen, eq(usoGratis.dia, dia), vigente(fecha)))
		.get();
	return {
		dia,
		imagenes: fila?.imagenes ?? 0,
		conexiones: fila?.conexiones ?? 0,
		visitantes: fila?.visitantes ?? 0,
		...leerTope(db)
	};
}
