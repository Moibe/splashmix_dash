// Consultas del visor de administración (/admin). Solo lectura.
// Reciben la base como parámetro para poder probarlas con una base en memoria.
import { and, count, desc, eq, gte, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './db/schema';
import { actionCall, creacion, funelCompra, usoToken } from './db/schema';
import { hoyGratis } from './gratis';

type Base = BetterSQLite3Database<typeof schema>;

export const TABLAS = ['creacion', 'action_call', 'funel_compra'] as const;
export type Tabla = (typeof TABLAS)[number];
export const POR_PAGINA = 50;

// created_at se guarda en segundos; las respuestas llevan las fechas en ISO.
const iso = (segundos: number | null | undefined) => (segundos ? new Date(segundos * 1000).toISOString() : null);

export function esTabla(v: unknown): v is Tabla {
	return TABLAS.includes(v as Tabla);
}

// Una página de filas, de la más reciente a la más antigua. `q` filtra por texto contenido.
export function listar(db: Base, tabla: Tabla, pagina: number, q: string) {
	const patron = `%${q}%`;
	const desde = (Math.max(1, Math.floor(pagina) || 1) - 1) * POR_PAGINA;
	let filtro: SQL | undefined;

	if (tabla === 'creacion') {
		if (q) {
			filtro = or(
				like(creacion.correo, patron),
				like(creacion.prompt, patron),
				like(creacion.displayName, patron),
				like(creacion.proveedor, patron)
			);
		}
		return {
			total: db.select({ n: count() }).from(creacion).where(filtro).get()?.n ?? 0,
			filas: db.select().from(creacion).where(filtro).orderBy(desc(creacion.id)).limit(POR_PAGINA).offset(desde).all()
		};
	}
	if (tabla === 'action_call') {
		if (q) {
			filtro = or(like(actionCall.email, patron), like(actionCall.usuario, patron), like(actionCall.displayName, patron));
		}
		return {
			total: db.select({ n: count() }).from(actionCall).where(filtro).get()?.n ?? 0,
			filas: db.select().from(actionCall).where(filtro).orderBy(desc(actionCall.updatedAt)).limit(POR_PAGINA).offset(desde).all()
		};
	}
	if (q) {
		filtro = or(like(funelCompra.mail, patron), like(funelCompra.usuario, patron), like(funelCompra.accion, patron));
	}
	return {
		total: db.select({ n: count() }).from(funelCompra).where(filtro).get()?.n ?? 0,
		filas: db.select().from(funelCompra).where(filtro).orderBy(desc(funelCompra.id)).limit(POR_PAGINA).offset(desde).all()
	};
}

// Números de la cabecera. Un error de generación se guarda como una fila cuyo prompt empieza con "error:".
export function resumen(db: Base) {
	const esError = sql`${creacion.prompt} like 'error:%'`;
	const general = db
		.select({
			generaciones: sql<number>`coalesce(sum(case when ${esError} then 0 else 1 end), 0)`,
			errores: sql<number>`coalesce(sum(case when ${esError} then 1 else 0 end), 0)`,
			usuarios: sql<number>`count(distinct ${creacion.uid})`,
			calificacion: sql<number | null>`avg(case when ${creacion.calificacion} > 0 then ${creacion.calificacion} end)`
		})
		.from(creacion)
		.get();
	const ultimas24h =
		db
			.select({ n: count() })
			.from(creacion)
			.where(gte(creacion.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)))
			.get()?.n ?? 0;
	const compras = db
		.select({ accion: funelCompra.accion, n: count() })
		.from(funelCompra)
		.groupBy(funelCompra.accion)
		.all();
	const de = (accion: string) => compras.find((c) => c.accion === accion)?.n ?? 0;
	return {
		generaciones: general?.generaciones ?? 0,
		errores: general?.errores ?? 0,
		usuarios: general?.usuarios ?? 0,
		calificacion: general?.calificacion ?? null,
		ultimas24h,
		clicsComprar: de('click_buy'),
		clicsCancelar: de('cancel_buy'),
		ofertasMostradas: db.select({ n: count() }).from(actionCall).get()?.n ?? 0,
		// Imágenes gratis sin cuenta de hoy (día de la Ciudad de México) contra el tope diario.
		gratis: hoyGratis(db)
	};
}

// Uso de cada token de Hugging Face, por cuenta (tabla uso_token). Las fechas van en ISO.
export function usoPorCuenta(db: Base) {
	const ahora = Math.floor(Date.now() / 1000); // created_at se guarda en segundos
	const hace24h = ahora - 24 * 60 * 60;
	const hace7d = ahora - 7 * 24 * 60 * 60;
	const ok = sql`${usoToken.resultado} = 'ok'`;
	const cuantos = (condicion: SQL) => sql<number>`coalesce(sum(case when ${condicion} then 1 else 0 end), 0)`;

	const filas = db
		.select({
			proveedor: usoToken.proveedor,
			ok24h: cuantos(sql`${ok} and ${usoToken.createdAt} >= ${hace24h}`),
			ok7d: cuantos(sql`${ok} and ${usoToken.createdAt} >= ${hace7d}`),
			okTotal: cuantos(ok),
			faceidTotal: cuantos(sql`${ok} and ${usoToken.tarea} = 'faceid'`),
			sinCuota24h: cuantos(sql`${usoToken.resultado} = 'cuota' and ${usoToken.createdAt} >= ${hace24h}`),
			errores24h: cuantos(sql`${usoToken.resultado} = 'error' and ${usoToken.createdAt} >= ${hace24h}`),
			duracionMedia: sql<number | null>`avg(case when ${ok} and ${usoToken.createdAt} >= ${hace7d} then ${usoToken.segundos} end)`,
			ultimoUso: sql<number | null>`max(case when ${ok} then ${usoToken.createdAt} end)`
		})
		.from(usoToken)
		.groupBy(usoToken.proveedor)
		.all();
	const desde = db.select({ t: sql<number | null>`min(${usoToken.createdAt})` }).from(usoToken).get()?.t ?? null;
	return {
		desde: iso(desde),
		cuentas: filas.map((f) => ({ ...f, ultimoUso: iso(f.ultimoUso) }))
	};
}

// /admin → «Usuarios». La lista sale de Firestore (usuarios_ig, la lee la página); aquí se le agrega lo
// que anotaron las bitácoras de cada usuario. La SQLite existe desde el 2026-12-03: lo anterior se
// perdió con el MariaDB de Opalstack.
export const MAX_UIDS = 100;
const ULTIMAS = 25;

export type Actividad = {
	generaciones: number;
	errores: number;
	primera: string | null; // su primera fila en la bitácora (imagen o error)
	ultima: string | null; // su última imagen que salió bien
	calificacion: number | null;
	clicsComprar: number;
	cancelaciones: number;
	faceid: number;
	oferta: string | null; // la última vez que se le mostró la oferta de compra
};

const SIN_ACTIVIDAD: Actividad = {
	generaciones: 0,
	errores: 0,
	primera: null,
	ultima: null,
	calificacion: null,
	clicsComprar: 0,
	cancelaciones: 0,
	faceid: 0,
	oferta: null
};

// Cuándo empieza la bitácora (la fila más vieja de creacion); null si está vacía.
export function inicioBitacora(db: Base) {
	return iso(db.select({ t: sql<number | null>`min(${creacion.createdAt})` }).from(creacion).get()?.t);
}

// La actividad de cada uid, hasta MAX_UIDS. Solo vienen los que tienen algo anotado.
export function actividadPorUsuario(db: Base, uids: string[]): Record<string, Actividad> {
	const lista = [...new Set(uids)].slice(0, MAX_UIDS);
	const porUid: Record<string, Actividad> = {};
	if (lista.length === 0) return porUid;
	const de = (uid: string) => (porUid[uid] ??= { ...SIN_ACTIVIDAD });
	const esError = sql`${creacion.prompt} like 'error:%'`;

	const generaciones = db
		.select({
			uid: creacion.uid,
			generaciones: sql<number>`coalesce(sum(case when ${esError} then 0 else 1 end), 0)`,
			errores: sql<number>`coalesce(sum(case when ${esError} then 1 else 0 end), 0)`,
			primera: sql<number | null>`min(${creacion.createdAt})`,
			ultima: sql<number | null>`max(case when ${esError} then null else ${creacion.createdAt} end)`,
			calificacion: sql<number | null>`avg(case when ${creacion.calificacion} > 0 then ${creacion.calificacion} end)`
		})
		.from(creacion)
		.where(inArray(creacion.uid, lista))
		.groupBy(creacion.uid)
		.all();
	for (const f of generaciones) {
		Object.assign(de(f.uid), {
			generaciones: f.generaciones,
			errores: f.errores,
			primera: iso(f.primera),
			ultima: iso(f.ultima),
			calificacion: f.calificacion
		});
	}

	const compras = db
		.select({
			uid: funelCompra.uid,
			clics: sql<number>`coalesce(sum(case when ${funelCompra.accion} = 'click_buy' then 1 else 0 end), 0)`,
			cancelaciones: sql<number>`coalesce(sum(case when ${funelCompra.accion} = 'cancel_buy' then 1 else 0 end), 0)`
		})
		.from(funelCompra)
		.where(inArray(funelCompra.uid, lista))
		.groupBy(funelCompra.uid)
		.all();
	for (const f of compras) Object.assign(de(f.uid), { clicsComprar: f.clics, cancelaciones: f.cancelaciones });

	const faceid = db
		.select({ uid: usoToken.uid, n: count() })
		.from(usoToken)
		.where(and(inArray(usoToken.uid, lista), eq(usoToken.tarea, 'faceid'), eq(usoToken.resultado, 'ok')))
		.groupBy(usoToken.uid)
		.all();
	for (const f of faceid) if (f.uid) de(f.uid).faceid = f.n;

	const ofertas = db
		.select({ uid: actionCall.uid, t: sql<number | null>`max(${actionCall.updatedAt})` })
		.from(actionCall)
		.where(inArray(actionCall.uid, lista))
		.groupBy(actionCall.uid)
		.all();
	for (const f of ofertas) de(f.uid).oferta = iso(f.t);

	return porUid;
}

// La ficha de un usuario: su actividad y sus últimas filas en cada bitácora.
export function detalleDe(db: Base, uid: string) {
	return {
		actividad: actividadPorUsuario(db, [uid])[uid] ?? { ...SIN_ACTIVIDAD },
		generaciones: db
			.select({
				id: creacion.id,
				createdAt: creacion.createdAt,
				prompt: creacion.prompt,
				promptType: creacion.promptType,
				estilo: creacion.estilo,
				estiloAgregado: creacion.estiloAgregado,
				proveedor: creacion.proveedor,
				calificacion: creacion.calificacion,
				mejora: creacion.mejora,
				promptMejorado: creacion.promptMejorado
			})
			.from(creacion)
			.where(eq(creacion.uid, uid))
			.orderBy(desc(creacion.id))
			.limit(ULTIMAS)
			.all(),
		compras: db
			.select({ id: funelCompra.id, accion: funelCompra.accion, createdAt: funelCompra.createdAt })
			.from(funelCompra)
			.where(eq(funelCompra.uid, uid))
			.orderBy(desc(funelCompra.id))
			.limit(ULTIMAS)
			.all(),
		oferta:
			db
				.select({ triggerAction: actionCall.triggerAction, createdAt: actionCall.createdAt, updatedAt: actionCall.updatedAt })
				.from(actionCall)
				.where(eq(actionCall.uid, uid))
				.orderBy(desc(actionCall.updatedAt))
				.limit(1)
				.get() ?? null
	};
}
