import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { anotarBanderas, banderasDelServidor, historialBanderas, momentos, personas } from '$lib/server/estudio';
import { leerJson } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Todo lo que el servidor tiene para el estudio de ventas (/admin → «Estudio»): el resumen de cada
// persona, los momentos del embudo de compra y el historial de las banderas. La página lo junta con
// los documentos de Firestore y arma los archivos.
export async function GET({ request }) {
	await exigirAdmin(request);
	return json({ personas: personas(db), momentos: momentos(db), banderas: historialBanderas(db) });
}

// { banderas: { 'avisos.refinar_prompt': 'todos', ... } } → lo que valen ahora las banderas de Firestore,
// como las ve el panel. Se anotan las que cambiaron (y las del servidor). Devuelve cuántas.
export async function POST({ request }) {
	const { email } = await exigirAdmin(request);
	const d = await leerJson(request);
	if (!d.banderas || typeof d.banderas !== 'object' || Array.isArray(d.banderas)) {
		error(400, { message: 'Se esperaba { banderas: {...} }', motivo: 'formato' });
	}
	const cambios = anotarBanderas(db, { ...(d.banderas as Record<string, unknown>), ...banderasDelServidor(db) }, email);
	return json({ cambios });
}
