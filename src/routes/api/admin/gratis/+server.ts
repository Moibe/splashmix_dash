import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import {
	GRATIS_POR_IP_AL_DIA,
	fijarAjustesGratis,
	hoyGratis,
	imagenesDeLaConexion,
	ipDe,
	leerPorVisitante,
	leerReto,
	reiniciarConexion,
	retosDeHoy
} from '$lib/server/gratis';
import { anotarBanderas, banderasDelServidor } from '$lib/server/estudio';
import { hayLlavesReto } from '$lib/server/reto';
import { leerJson } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';
import { ultimoProblema } from '$lib/server/turnstile';

// Las imágenes gratis sin cuenta, para /admin → «Banderas»: sus ajustes y cómo va el día.
// Los ajustes viven en la SQLite del servidor y no en Firestore: así solo los cambia un administrador.
// `ip` es la conexión del administrador que pregunta: se le dice cuánto lleva hoy, para sus pruebas.
const estado = (ip: string) => {
	const { porVisitante, fijado } = leerPorVisitante(db);
	return {
		porVisitante,
		porVisitanteFijado: fijado,
		porIpAlDia: GRATIS_POR_IP_AL_DIA,
		hoy: hoyGratis(db),
		miConexion: { imagenes: imagenesDeLaConexion(db, ip) },
		// La verificación anti-robots: el interruptor, si están las llaves, cómo va hoy y el último tropiezo.
		reto: { ...leerReto(db), llaves: hayLlavesReto(), hoy: retosDeHoy(db), problema: ultimoProblema() }
	};
};

export async function GET(event) {
	await exigirAdmin(event.request);
	return json(estado(ipDe(event)));
}

// { por_visitante?, tope_diario?, reto? } → fija las imágenes gratis de cada visitante (de por vida), el
// tope diario para todos juntos (cualquiera de los dos en 0 apaga las imágenes gratis) y si se pide la
// verificación anti-robots.
// { reiniciar_conexion: true } → para las pruebas del administrador: lo gastado sin cuenta desde su
// conexión deja de contar.
export async function POST(event) {
	const { email } = await exigirAdmin(event.request);
	const datos = await leerJson(event.request);
	const ip = ipDe(event);
	if (datos.reiniciar_conexion === true) {
		const imagenes = reiniciarConexion(db, ip);
		console.info(`[admin] imágenes gratis: se reinició una conexión (${imagenes} imágenes dejaron de contar)`);
		return json(estado(ip));
	}
	const fijados = fijarAjustesGratis(db, datos, email);
	// Para el estudio de ventas: el cambio queda en el historial de banderas.
	anotarBanderas(db, banderasDelServidor(db), email);
	console.info(`[admin] imágenes gratis: ${fijados.join(', ')}`);
	return json(estado(ip));
}
