// Consultas del visor de administración (/admin). Solo lectura.
// Reciben la base como parámetro para poder probarlas con una base en memoria.
import { count, desc, gte, like, or, sql, type SQL } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './db/schema';
import { actionCall, creacion, funelCompra, usoToken } from './db/schema';

type Base = BetterSQLite3Database<typeof schema>;

export const TABLAS = ['creacion', 'action_call', 'funel_compra'] as const;
export type Tabla = (typeof TABLAS)[number];
export const POR_PAGINA = 50;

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
		ofertasMostradas: db.select({ n: count() }).from(actionCall).get()?.n ?? 0
	};
}

// Uso de cada token de Hugging Face, por cuenta (tabla uso_token). Las fechas van en ISO.
export function usoPorCuenta(db: Base) {
	const ahora = Math.floor(Date.now() / 1000); // created_at se guarda en segundos
	const hace24h = ahora - 24 * 60 * 60;
	const hace7d = ahora - 7 * 24 * 60 * 60;
	const ok = sql`${usoToken.resultado} = 'ok'`;
	const cuantos = (condicion: SQL) => sql<number>`coalesce(sum(case when ${condicion} then 1 else 0 end), 0)`;
	const iso = (segundos: number | null) => (segundos ? new Date(segundos * 1000).toISOString() : null);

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
