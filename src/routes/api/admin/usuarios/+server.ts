import { json } from '@sveltejs/kit';
import { MAX_UIDS, actividadPorUsuario, inicioBitacora } from '$lib/server/admin';
import { db } from '$lib/server/db';
import { exigirAdmin } from '$lib/server/sesion';

// ?uids=a,b,c → lo que anotaron las bitácoras de cada usuario (hasta 100), para completar la lista de
// /admin → «Usuarios». La lista misma la lee la página de Firestore.
export async function GET({ request, url }) {
	await exigirAdmin(request);
	const uids = (url.searchParams.get('uids') || '')
		.split(',')
		.map((u) => u.trim())
		.filter((u) => u && u.length <= 200)
		.slice(0, MAX_UIDS);
	return json({ desde: inicioBitacora(db), porUid: actividadPorUsuario(db, uids) });
}
