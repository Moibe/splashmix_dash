import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { MAX_DATOS, TIPOS_MOMENTO, anotarMomento } from '$lib/server/estudio';
import { leerJson } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// { tipo: oferta | click_buy | cancel_buy, datos } → guarda ese momento del embudo de compra con la foto
// que manda la página (banderas, contadores, precio, contexto), para estudiarlo después.
export async function POST({ request }) {
	const { uid } = await exigirUsuario(request);
	const d = await leerJson(request);
	const datos = d.datos;
	if (typeof d.tipo !== 'string' || !TIPOS_MOMENTO.has(d.tipo) || !datos || typeof datos !== 'object' || Array.isArray(datos)) {
		error(400, { message: 'Se esperaba { tipo: oferta | click_buy | cancel_buy, datos: {...} }', motivo: 'formato' });
	}
	if (JSON.stringify(datos).length > MAX_DATOS) error(400, { message: 'La foto del momento es demasiado grande', motivo: 'formato' });
	anotarMomento(db, uid, d.tipo, datos as Record<string, unknown>);
	return json({ success: true });
}
