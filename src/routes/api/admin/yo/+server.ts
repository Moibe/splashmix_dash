import { json } from '@sveltejs/kit';
import { esAdmin, exigirUsuario } from '$lib/server/sesion';

// Dice si quien tiene la sesión es administrador, para que la página muestre o no el enlace a /admin.
export async function GET({ request }) {
	return json({ admin: esAdmin(await exigirUsuario(request)) });
}
