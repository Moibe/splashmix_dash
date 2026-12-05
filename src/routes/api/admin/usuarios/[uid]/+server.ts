import { error, json } from '@sveltejs/kit';
import { detalleDe, inicioBitacora } from '$lib/server/admin';
import { db } from '$lib/server/db';
import { exigirAdmin } from '$lib/server/sesion';

// La ficha de un usuario en /admin → «Usuarios»: su actividad y sus últimas imágenes en la bitácora.
export async function GET({ request, params }) {
	await exigirAdmin(request);
	const uid = params.uid.trim();
	if (!uid || uid.length > 200) error(400, { message: 'uid inválido', motivo: 'formato' });
	return json({ desde: inicioBitacora(db), ...detalleDe(db, uid) });
}
