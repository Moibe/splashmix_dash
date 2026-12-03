import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { actionCall } from '$lib/server/db/schema';
import { booleano, entero, numero, texto } from '$lib/server/campos';
import { leerJson } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// Guarda la foto del usuario cuando rebasa un umbral (ver evaluarActionCall en firebase.js).
// Una fila por usuario: si ya existe, se actualiza.
export async function POST({ request }) {
	const { uid, email } = await exigirUsuario(request);
	const d = await leerJson(request);
	const usuario = texto(d.usuario, 255);
	if (!usuario) error(400, { message: 'Falta usuario', motivo: 'formato' });
	const valores = {
		uid,
		email,
		displayName: texto(d.displayName, 255),
		actionCall: booleano(d.action_call),
		triggerAction: texto(d.trigger_action, 255),
		countryHeader: texto(d.country_header, 10),
		countryIp: texto(d.country_ip, 10),
		creditos: entero(d.creditos),
		estaHora: entero(d.esta_hora),
		explicitCounter: entero(d.explicit_counter),
		fechaRegistro: texto(d.fecha_registro, 40),
		gaClient: texto(d.gaClient, 255),
		openUse: booleano(d.open_use),
		ritmo: numero(d.ritmo),
		streak: entero(d.streak),
		ultimaGeneracionHora: texto(d.ultima_generacion_hora, 40),
		ultimoUso: texto(d.ultimo_uso, 40),
		usos: entero(d.usos)
	};
	await db
		.insert(actionCall)
		.values({ usuario, ...valores })
		.onConflictDoUpdate({ target: actionCall.usuario, set: { ...valores, updatedAt: new Date() } });
	return json({ success: true });
}
