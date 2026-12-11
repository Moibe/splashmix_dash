import { json } from '@sveltejs/kit';
import { casillas } from '$lib/server/laboratorio';
import { esAdmin, exigirUsuario } from '$lib/server/sesion';

// Dice si quien tiene la sesión es administrador, para que la página muestre o no el enlace a /admin.
// A un administrador le dice también cuántas casillas tiene el laboratorio de InstantID.
export async function GET({ request }) {
	const admin = esAdmin(await exigirUsuario(request));
	return json(admin ? { admin, casillasLab: casillas().length } : { admin });
}
