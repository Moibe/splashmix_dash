import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { GRATIS_POR_IP_AL_DIA, fijarAjustesGratis, hoyGratis, leerPorVisitante, leerReto, retosDeHoy } from '$lib/server/gratis';
import { hayLlavesReto } from '$lib/server/reto';
import { leerJson } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';
import { ultimoProblema } from '$lib/server/turnstile';

// Las imágenes gratis sin cuenta, para /admin → «Banderas»: sus ajustes y cómo va el día.
// Los ajustes viven en la SQLite del servidor y no en Firestore: así solo los cambia un administrador.
const estado = () => {
	const { porVisitante, fijado } = leerPorVisitante(db);
	return {
		porVisitante,
		porVisitanteFijado: fijado,
		porIpAlDia: GRATIS_POR_IP_AL_DIA,
		hoy: hoyGratis(db),
		// La verificación anti-robots: el interruptor, si están las llaves, cómo va hoy y el último tropiezo.
		reto: { ...leerReto(db), llaves: hayLlavesReto(), hoy: retosDeHoy(db), problema: ultimoProblema() }
	};
};

export async function GET({ request }) {
	await exigirAdmin(request);
	return json(estado());
}

// { por_visitante?, tope_diario?, reto? } → fija las imágenes gratis de cada visitante (de por vida), el
// tope diario para todos juntos (cualquiera de los dos en 0 apaga las imágenes gratis) y si se pide la
// verificación anti-robots.
export async function POST({ request }) {
	const { email } = await exigirAdmin(request);
	const fijados = fijarAjustesGratis(db, await leerJson(request), email);
	console.info(`[admin] imágenes gratis: ${fijados.join(', ')}`);
	return json(estado());
}
