// Imágenes gratis para quien usa la app sin cuenta (sesión anónima de Firebase). Tres topes, que se
// revisan aquí antes de gastar GPU:
// - por visitante: las de por vida de su uid anónimo, que fija un administrador en /admin → «Banderas»;
// - por conexión: GRATIS_POR_IP_AL_DIA al día, para que borrar la sesión y volver no regale más;
// - para todos juntos: el tope diario, que también se fija en «Banderas».
// Cualquiera de los dos ajustes en 0 apaga las imágenes gratis.
// Los días van de medianoche a medianoche en la Ciudad de México.
// Las consultas a OpenAI (clasificar, estilos y mejorar) de quien no tiene cuenta también tienen tope: cuestan,
// y una sesión anónima la puede sacar cualquiera sin nada.
// Las funciones reciben la base como parámetro para poder probarlas con una base en memoria.
import { error } from '@sveltejs/kit';
import { and, count, countDistinct, eq, gte, inArray, ne, or, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './db/schema';
import { ajuste, creacion, usoGratis } from './db/schema';

type Base = BetterSQLite3Database<typeof schema>;

export const POR_VISITANTE_POR_OMISION = 3;
export const POR_VISITANTE_MAXIMO = 100;
export const GRATIS_POR_IP_AL_DIA = 3;
export const TOPE_DIARIO_POR_OMISION = 100;
export const TOPE_DIARIO_MAXIMO = 10_000;
// Consultas a OpenAI de quien no tiene cuenta: por visitante (de por vida), por conexión al día y, para
// todos juntos, tantas veces el tope diario de imágenes. Cada imagen hace dos (clasificar y estilos), o
// tres con «Mejorar el prompt con OpenAI» o «Traducir el prompt al inglés» prendida para todos (nunca las
// dos consultas en la misma imagen); las de un visitante crecen
// con sus imágenes, con margen para reintentos.
const CONSULTAS_POR_IMAGEN_PROPIA = 6;
const CONSULTAS_POR_IP_AL_DIA = 45;
const CONSULTAS_POR_IMAGEN_DEL_TOPE = 15;
// Filas que puede anotar un visitante en la bitácora de generaciones: una por imagen y, de sobra,
// algunos errores.
const REGISTROS_DE_SOBRA = 7;
// Una imagen en curso aparta su lugar; si el proceso se cae a media generación, el lugar se libera solo.
const PENDIENTE_VIGENTE_S = 5 * 60;
const CLAVE_TOPE = 'gratis.tope_diario';
const CLAVE_POR_VISITANTE = 'gratis.por_visitante';
const CLAVE_RETO = 'gratis.reto';

export type MotivoGratis = 'gratis_agotado' | 'gratis_hoy';

// Lo que dice el servidor; la página muestra su propio texto según el motivo.
const MENSAJES: Record<MotivoGratis, string> = {
	gratis_agotado: 'Ya usaste tus imágenes gratis. Inicia sesión con Google para seguir creando.',
	gratis_hoy: 'Por hoy se terminaron las imágenes gratis. Inicia sesión con Google para seguir creando.'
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

// Un ajuste que fijó un administrador (tabla `ajuste`), o null si nadie lo ha fijado o no sirve.
function leerAjuste(db: Base, clave: string, maximo: number): number | null {
	const fila = db.select({ valor: ajuste.valor }).from(ajuste).where(eq(ajuste.clave, clave)).get();
	const n = Number(fila?.valor);
	return fila && Number.isInteger(n) && n >= 0 ? Math.min(n, maximo) : null;
}

function fijarAjuste(db: Base, clave: string, valor: number, quien: string | null) {
	const valores = { valor: String(valor), quien, updatedAt: new Date() };
	db.insert(ajuste)
		.values({ clave, ...valores })
		.onConflictDoUpdate({ target: ajuste.clave, set: valores })
		.run();
}

/** El tope diario para todos juntos y si un administrador ya lo fijó (si no, vale el de omisión). */
export function leerTope(db: Base): { tope: number; fijado: boolean } {
	const n = leerAjuste(db, CLAVE_TOPE, TOPE_DIARIO_MAXIMO);
	return n === null ? { tope: TOPE_DIARIO_POR_OMISION, fijado: false } : { tope: n, fijado: true };
}

/** Las imágenes gratis de cada visitante, de por vida, y si un administrador ya las fijó. */
export function leerPorVisitante(db: Base): { porVisitante: number; fijado: boolean } {
	const n = leerAjuste(db, CLAVE_POR_VISITANTE, POR_VISITANTE_MAXIMO);
	return n === null ? { porVisitante: POR_VISITANTE_POR_OMISION, fijado: false } : { porVisitante: n, fijado: true };
}

export function fijarTope(db: Base, tope: number, quien: string | null) {
	fijarAjuste(db, CLAVE_TOPE, tope, quien);
}

export function fijarPorVisitante(db: Base, porVisitante: number, quien: string | null) {
	fijarAjuste(db, CLAVE_POR_VISITANTE, porVisitante, quien);
}

/** Si la verificación anti-robots está encendida (lo está mientras nadie la apague) y si alguien ya la fijó. */
export function leerReto(db: Base): { encendido: boolean; fijado: boolean } {
	const n = leerAjuste(db, CLAVE_RETO, 1);
	return n === null ? { encendido: true, fijado: false } : { encendido: n === 1, fijado: true };
}

export function fijarReto(db: Base, encendido: boolean, quien: string | null) {
	fijarAjuste(db, CLAVE_RETO, encendido ? 1 : 0, quien);
}

const entero = (maximo: number) => (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= maximo;

const AJUSTES: { campo: string; sirve: (v: unknown) => boolean; regla: string; fijar: (db: Base, v: never, quien: string | null) => void }[] = [
	{
		campo: 'por_visitante',
		sirve: entero(POR_VISITANTE_MAXIMO),
		regla: `Las imágenes por visitante deben ser un número entero de 0 a ${POR_VISITANTE_MAXIMO}`,
		fijar: fijarPorVisitante
	},
	{
		campo: 'tope_diario',
		sirve: entero(TOPE_DIARIO_MAXIMO),
		regla: `El tope diario debe ser un número entero de 0 a ${TOPE_DIARIO_MAXIMO}`,
		fijar: fijarTope
	},
	{ campo: 'reto', sirve: (v) => typeof v === 'boolean', regla: 'La verificación anti-robots debe ser true o false', fijar: fijarReto }
];

/**
 * Lo que manda /admin → «Banderas», { por_visitante?, tope_diario?, reto? }: revisa todo antes de guardar
 * nada y responde 400 si algo no sirve. Devuelve lo que fijó, para la bitácora del servidor.
 */
export function fijarAjustesGratis(db: Base, datos: Record<string, unknown>, quien: string | null): string[] {
	const cambios = AJUSTES.filter((a) => datos[a.campo] !== undefined);
	if (cambios.length === 0) error(400, { message: 'Falta por_visitante, tope_diario o reto', motivo: 'formato' });
	for (const a of cambios) {
		if (!a.sirve(datos[a.campo])) error(400, { message: a.regla, motivo: 'formato' });
	}
	for (const a of cambios) a.fijar(db, datos[a.campo] as never, quien);
	return cambios.map((a) => `${a.campo} = ${datos[a.campo]}`);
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
const esConsulta = inArray(usoGratis.tarea, ['clasificar', 'estilos', 'mejorar']);

export type Cupo = {
	activo: boolean; // false = el tope diario o las imágenes por visitante están en 0: sin cuenta no se genera nada
	porVisitante: number;
	usadas: number; // las que ya usó este visitante (0 si todavía no tiene sesión)
	quedan: number; // las que puede crear ahora mismo
	motivo: MotivoGratis | null; // por qué quedan = 0
};

/** Cuántas imágenes gratis le quedan a un visitante (uid anónimo, o null si aún no tiene sesión). */
export function cupoDe(db: Base, uid: string | null, ip: string, fecha = new Date()): Cupo {
	const { tope } = leerTope(db);
	const { porVisitante } = leerPorVisitante(db);
	const activo = tope > 0 && porVisitante > 0;
	const dia = eq(usoGratis.dia, diaEnMexico(fecha));
	const usadas = uid ? contar(db, esImagen, eq(usoGratis.uid, uid), vigente(fecha)) : 0;
	const deLaIp = contar(db, esImagen, dia, eq(usoGratis.ip, ip), vigente(fecha));
	const deTodos = contar(db, esImagen, dia, vigente(fecha));
	// Cuentan las que ya creó: si un administrador sube el número, quien ya había usado las suyas
	// vuelve a tener; si lo baja, no queda debiendo.
	const propias = Math.max(0, porVisitante - usadas);
	const hoy = Math.max(0, Math.min(GRATIS_POR_IP_AL_DIA - deLaIp, tope - deTodos));
	const quedan = activo ? Math.min(propias, hoy) : 0;
	return {
		activo,
		porVisitante,
		usadas,
		quedan,
		// Apagadas, se dice que por hoy no hay (la página, de todos modos, pide entrar con su texto de siempre).
		motivo: quedan > 0 ? null : activo && propias === 0 ? 'gratis_agotado' : 'gratis_hoy'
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
export function anotarConsulta(db: Base, uid: string, ip: string, tarea: 'clasificar' | 'estilos' | 'mejorar', fecha = new Date()) {
	const { tope } = leerTope(db);
	const { porVisitante } = leerPorVisitante(db);
	const dia = diaEnMexico(fecha);
	if (
		tope === 0 ||
		porVisitante === 0 ||
		contar(db, esConsulta, eq(usoGratis.uid, uid)) >= porVisitante * CONSULTAS_POR_IMAGEN_PROPIA ||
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
	if (n >= leerPorVisitante(db).porVisitante + REGISTROS_DE_SOBRA) {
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

// La verificación anti-robots (Turnstile, ver reto.ts). Quien la pasa queda anotado aquí mismo, con la
// tarea 'reto', que no cuenta como imagen ni como consulta: se pasa una sola vez por visitante.
const esReto = eq(usoGratis.tarea, 'reto');

export function pasoReto(db: Base, uid: string): boolean {
	return contar(db, esReto, eq(usoGratis.uid, uid)) > 0;
}

/** Anota que un visitante pasó: 'ok', o 'sin-respuesta' si Cloudflare no contestó y se le dejó pasar. */
export function anotarReto(db: Base, uid: string, ip: string, estado: 'ok' | 'sin-respuesta', fecha = new Date()) {
	db.insert(usoGratis).values({ uid, ip, tarea: 'reto', estado, dia: diaEnMexico(fecha), createdAt: fecha }).run();
}

/** Para /admin: cuántos visitantes pasaron hoy la verificación y a cuántos se les dejó pasar sin ella. */
export function retosDeHoy(db: Base, fecha = new Date()): { pasaron: number; sinRespuesta: number } {
	const dia = eq(usoGratis.dia, diaEnMexico(fecha));
	return {
		pasaron: contar(db, esReto, dia, eq(usoGratis.estado, 'ok')),
		sinRespuesta: contar(db, esReto, dia, eq(usoGratis.estado, 'sin-respuesta'))
	};
}

/** Para /admin: las imágenes gratis que lleva hoy una conexión. */
export function imagenesDeLaConexion(db: Base, ip: string, fecha = new Date()): number {
	return contar(db, esImagen, eq(usoGratis.dia, diaEnMexico(fecha)), eq(usoGratis.ip, ip), vigente(fecha));
}

/**
 * Para las pruebas de un administrador: lo que se haya gastado sin cuenta desde una conexión (imágenes
 * y consultas, de cualquier día) deja de contar, para la conexión, para el visitante que lo gastó y
 * para el tope del día. Las filas se quedan, marcadas 'reiniciada'; la verificación anti-robots ya
 * pasada no se toca. Devuelve cuántas imágenes dejaron de contar.
 */
export function reiniciarConexion(db: Base, ip: string, fecha = new Date()): number {
	if (ip === 'desconocida') return 0;
	const deEsaConexion = and(eq(usoGratis.ip, ip), ne(usoGratis.tarea, 'reto'));
	const imagenes = contar(db, esImagen, eq(usoGratis.ip, ip), vigente(fecha));
	db.update(usoGratis)
		.set({ estado: 'reiniciada' })
		.where(and(deEsaConexion, inArray(usoGratis.estado, ['ok', 'pendiente'])))
		.run();
	return imagenes;
}
