import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { GRATIS_POR_IP_AL_DIA, GRATIS_POR_VISITANTE, TOPE_DIARIO_MAXIMO, fijarTope, hoyGratis } from '$lib/server/gratis';
import { leerJson } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Las imágenes gratis sin cuenta, para /admin → «Banderas»: los topes y cómo va el día.
// El tope diario vive en la SQLite del servidor y no en Firestore: así solo lo cambia un administrador.
const estado = () => ({
	porVisitante: GRATIS_POR_VISITANTE,
	porIpAlDia: GRATIS_POR_IP_AL_DIA,
	maximo: TOPE_DIARIO_MAXIMO,
	hoy: hoyGratis(db)
});

export async function GET({ request }) {
	await exigirAdmin(request);
	return json(estado());
}

// { tope_diario } → fija el tope diario de imágenes gratis, para todos juntos. 0 = no hay imágenes gratis.
export async function POST({ request }) {
	const { email } = await exigirAdmin(request);
	const { tope_diario } = await leerJson(request);
	if (typeof tope_diario !== 'number' || !Number.isInteger(tope_diario) || tope_diario < 0 || tope_diario > TOPE_DIARIO_MAXIMO) {
		error(400, { message: `El tope debe ser un número entero de 0 a ${TOPE_DIARIO_MAXIMO}`, motivo: 'formato' });
	}
	fijarTope(db, tope_diario, email);
	console.info(`[admin] tope diario de imágenes gratis: ${tope_diario}`);
	return json(estado());
}
