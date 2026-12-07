import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { GRATIS_POR_IP_AL_DIA, fijarAjustesGratis, hoyGratis, leerPorVisitante } from '$lib/server/gratis';
import { leerJson } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Las imágenes gratis sin cuenta, para /admin → «Banderas»: sus ajustes y cómo va el día.
// Los ajustes viven en la SQLite del servidor y no en Firestore: así solo los cambia un administrador.
const estado = () => {
	const { porVisitante, fijado } = leerPorVisitante(db);
	return { porVisitante, porVisitanteFijado: fijado, porIpAlDia: GRATIS_POR_IP_AL_DIA, hoy: hoyGratis(db) };
};

export async function GET({ request }) {
	await exigirAdmin(request);
	return json(estado());
}

// { por_visitante?, tope_diario? } → fija las imágenes gratis de cada visitante (de por vida) y el tope
// diario para todos juntos. Cualquiera de los dos en 0 apaga las imágenes gratis.
export async function POST({ request }) {
	const { email } = await exigirAdmin(request);
	const fijados = fijarAjustesGratis(db, await leerJson(request), email);
	console.info(`[admin] imágenes gratis: ${fijados.join(', ')}`);
	return json(estado());
}
