import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { funelCompra } from '$lib/server/db/schema';
import { texto } from '$lib/server/campos';
import { leerJson } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

const ACCIONES = new Set(['click_buy', 'cancel_buy']);

// { usuario, accion } → un evento del embudo de compra.
export async function POST({ request }) {
	const { uid, email } = await exigirUsuario(request);
	const d = await leerJson(request);
	const usuario = texto(d.usuario, 255);
	const accion = texto(d.accion, 40);
	if (!usuario || !accion || !ACCIONES.has(accion)) {
		error(400, { message: 'Se esperaba { usuario, accion: click_buy | cancel_buy }', motivo: 'formato' });
	}
	await db.insert(funelCompra).values({ uid, usuario, mail: email, accion });
	return json({ success: true });
}
