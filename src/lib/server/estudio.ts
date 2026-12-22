// El «estudio»: lo que se guarda para analizar después qué lleva a una venta. Tres piezas:
// el historial de las banderas (qué valía cada una en cada fecha), los momentos del embudo de compra
// con la foto de ese instante, y un resumen por persona de todo lo que anotaron las bitácoras.
// Las funciones reciben la base como parámetro para poder probarlas con una base en memoria.
import { desc, eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './db/schema';
import { actionCall, banderaCambio, creacion, funelCompra, momento, usoGratis, usoToken } from './db/schema';
import { leerPorVisitante, leerReto, leerTope } from './gratis';

type Base = BetterSQLite3Database<typeof schema>;

export const TIPOS_MOMENTO = new Set(['oferta', 'click_buy', 'cancel_buy']);
// Tope de la foto de un momento, ya en JSON.
export const MAX_DATOS = 12_000;
const MAX_BANDERAS = 200;

const iso = (segundos: number | null | undefined) => (segundos ? new Date(segundos * 1000).toISOString() : null);

// Las banderas que viven en el servidor, con las mismas claves que usa el historial.
export function banderasDelServidor(db: Base): Record<string, unknown> {
	return {
		'servidor.por_visitante': leerPorVisitante(db).porVisitante,
		'servidor.tope_diario': leerTope(db).tope,
		'servidor.reto': leerReto(db).encendido
	};
}

/**
 * Anota en el historial las banderas cuyo valor no es el último que se les conocía. Se le pasa lo que
 * valen ahora (todas o solo algunas); devuelve cuántas cambiaron.
 */
export function anotarBanderas(db: Base, valores: Record<string, unknown>, quien: string | null): number {
	const claves = Object.keys(valores)
		.filter((c) => /^[a-z_]+\.[a-z0-9_-]+$/i.test(c) && c.length <= 80)
		.slice(0, MAX_BANDERAS);
	let cambios = 0;
	for (const clave of claves) {
		const valor = JSON.stringify(valores[clave] ?? null);
		if (valor.length > 300) continue;
		const ultimo = db
			.select({ valor: banderaCambio.valor })
			.from(banderaCambio)
			.where(eq(banderaCambio.clave, clave))
			.orderBy(desc(banderaCambio.id))
			.limit(1)
			.get();
		if (ultimo?.valor === valor) continue;
		db.insert(banderaCambio).values({ clave, valor, quien }).run();
		cambios++;
	}
	return cambios;
}

/** Todo el historial, del cambio más antiguo al más reciente. */
export function historialBanderas(db: Base) {
	return db
		.select({ clave: banderaCambio.clave, valor: banderaCambio.valor, t: sql<number>`${banderaCambio.createdAt}` })
		.from(banderaCambio)
		.orderBy(banderaCambio.id)
		.all()
		.map((f) => ({ clave: f.clave, valor: JSON.parse(f.valor) as unknown, fecha: iso(f.t) }));
}

/** Guarda un momento del embudo con su foto, a la que se le agregan las banderas del servidor. */
export function anotarMomento(db: Base, uid: string, tipo: string, datos: Record<string, unknown>) {
	const banderas = { ...(datos.banderas && typeof datos.banderas === 'object' ? datos.banderas : {}), ...banderasDelServidor(db) };
	db.insert(momento).values({ uid, tipo, datos: JSON.stringify({ ...datos, banderas }) }).run();
}

export function momentos(db: Base) {
	return db
		.select({ uid: momento.uid, tipo: momento.tipo, datos: momento.datos, t: sql<number>`${momento.createdAt}` })
		.from(momento)
		.orderBy(momento.id)
		.all()
		.map((f) => ({ uid: f.uid, tipo: f.tipo, fecha: iso(f.t), datos: JSON.parse(f.datos) as Record<string, unknown> }));
}

type Persona = Record<string, string | number | null>;

/**
 * Una entrada por cada uid que aparece en alguna bitácora, con todo lo que se le puede contar:
 * imágenes (y de qué tipo), Face ID, la oferta, los clics en comprar y lo que creó sin cuenta.
 */
export function personas(db: Base): Record<string, Persona> {
	const porUid: Record<string, Persona> = {};
	const de = (uid: string) => (porUid[uid] ??= {});
	const esError = sql`${creacion.prompt} like 'error:%'`;
	const tipo = (t: string) => sql<number>`coalesce(sum(case when not ${esError} and ${creacion.promptType} like ${'%' + t + '%'} then 1 else 0 end), 0)`;

	const imagenes = db
		.select({
			uid: creacion.uid,
			imagenes: sql<number>`coalesce(sum(case when ${esError} then 0 else 1 end), 0)`,
			errores: sql<number>`coalesce(sum(case when ${esError} then 1 else 0 end), 0)`,
			primera: sql<number | null>`min(${creacion.createdAt})`,
			ultima: sql<number | null>`max(${creacion.createdAt})`,
			dias: sql<number>`count(distinct date(${creacion.createdAt}, 'unixepoch'))`,
			explicitas: tipo('explicit'),
			personaje: tipo('specific_character'),
			conTexto: tipo('text_heavy'),
			conEstilo: sql<number>`coalesce(sum(case when not ${esError} and ${creacion.estilo} is not null and ${creacion.estilo} != '' and ${creacion.estilo} != 'sin_estilo' then 1 else 0 end), 0)`,
			// Las que se crearon con el prompt mejorado por OpenAI (de FLUX.2 no se sabe si lo reescribió).
			mejoradas: sql<number>`coalesce(sum(case when not ${esError} and ${creacion.mejora} in ('openai', 'openai+flux2') then 1 else 0 end), 0)`,
			// Las que se crearon con el prompt solo traducido al inglés.
			traducidas: sql<number>`coalesce(sum(case when not ${esError} and ${creacion.mejora} in ('traducido', 'traducido+flux2') then 1 else 0 end), 0)`,
			largoPrompt: sql<number | null>`avg(case when ${esError} then null else length(${creacion.prompt}) end)`,
			calificacion: sql<number | null>`avg(case when ${creacion.calificacion} > 0 then ${creacion.calificacion} end)`
		})
		.from(creacion)
		.groupBy(creacion.uid)
		.all();
	for (const f of imagenes) {
		Object.assign(de(f.uid), {
			imagenes: f.imagenes,
			errores: f.errores,
			primera_imagen: iso(f.primera),
			ultima_imagen: iso(f.ultima),
			dias_con_imagenes: f.dias,
			imagenes_explicitas: f.explicitas,
			imagenes_con_personaje: f.personaje,
			imagenes_con_texto: f.conTexto,
			imagenes_con_estilo: f.conEstilo,
			imagenes_con_prompt_mejorado: f.mejoradas,
			imagenes_con_prompt_traducido: f.traducidas,
			largo_medio_del_prompt: f.largoPrompt === null ? null : Math.round(f.largoPrompt),
			calificacion_media: f.calificacion
		});
	}

	const faceid = db
		.select({ uid: usoToken.uid, n: sql<number>`count(*)` })
		.from(usoToken)
		.where(sql`${usoToken.tarea} = 'faceid' and ${usoToken.resultado} = 'ok' and ${usoToken.uid} is not null`)
		.groupBy(usoToken.uid)
		.all();
	for (const f of faceid) if (f.uid) de(f.uid).imagenes_faceid = f.n;

	const sinGpu = db
		.select({ uid: usoToken.uid, n: sql<number>`count(*)` })
		.from(usoToken)
		.where(sql`${usoToken.resultado} != 'ok' and ${usoToken.uid} is not null`)
		.groupBy(usoToken.uid)
		.all();
	for (const f of sinGpu) if (f.uid) de(f.uid).intentos_fallidos_de_gpu = f.n;

	const ofertas = db
		.select({
			uid: actionCall.uid,
			disparo: actionCall.triggerAction,
			primera: sql<number | null>`min(${actionCall.createdAt})`,
			ultima: sql<number | null>`max(${actionCall.updatedAt})`
		})
		.from(actionCall)
		.groupBy(actionCall.uid)
		.all();
	for (const f of ofertas) {
		Object.assign(de(f.uid), { oferta_disparada_por: f.disparo, oferta_primera_vez: iso(f.primera), oferta_ultima_vez: iso(f.ultima) });
	}

	const embudo = db
		.select({
			uid: funelCompra.uid,
			clics: sql<number>`coalesce(sum(case when ${funelCompra.accion} = 'click_buy' then 1 else 0 end), 0)`,
			cancelaciones: sql<number>`coalesce(sum(case when ${funelCompra.accion} = 'cancel_buy' then 1 else 0 end), 0)`,
			primerClic: sql<number | null>`min(case when ${funelCompra.accion} = 'click_buy' then ${funelCompra.createdAt} end)`,
			ultimoClic: sql<number | null>`max(case when ${funelCompra.accion} = 'click_buy' then ${funelCompra.createdAt} end)`
		})
		.from(funelCompra)
		.groupBy(funelCompra.uid)
		.all();
	for (const f of embudo) {
		Object.assign(de(f.uid), {
			clics_en_comprar: f.clics,
			cancelaciones: f.cancelaciones,
			primer_clic_en_comprar: iso(f.primerClic),
			ultimo_clic_en_comprar: iso(f.ultimoClic)
		});
	}

	const vistas = db
		.select({ uid: momento.uid, n: sql<number>`count(*)` })
		.from(momento)
		.where(eq(momento.tipo, 'oferta'))
		.groupBy(momento.uid)
		.all();
	for (const f of vistas) de(f.uid).veces_que_vio_la_oferta = f.n;

	// Lo creado sin cuenta. Quien después entra con Google conserva su uid, así que se suma a su fila.
	const gratis = db
		.select({
			uid: usoGratis.uid,
			n: sql<number>`coalesce(sum(case when ${usoGratis.tarea} = 'generar' and ${usoGratis.estado} = 'ok' then 1 else 0 end), 0)`,
			primera: sql<number | null>`min(${usoGratis.createdAt})`
		})
		.from(usoGratis)
		.groupBy(usoGratis.uid)
		.all();
	for (const f of gratis) Object.assign(de(f.uid), { imagenes_gratis_sin_cuenta: f.n, primera_visita_sin_cuenta: iso(f.primera) });

	return porUid;
}
