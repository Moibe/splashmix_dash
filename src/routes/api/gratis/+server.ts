import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { cupoDe, ipDe } from '$lib/server/gratis';
import { retoPara } from '$lib/server/reto';
import { limitar, usuarioOpcional } from '$lib/server/sesion';

// Cuántas imágenes gratis le quedan a quien usa la app sin cuenta, para que la página lo diga antes
// de que escriba. Atiende sin sesión (quien acaba de llegar todavía no la tiene) y con la sesión
// anónima (entonces descuenta también las que ya usó). A una cuenta de Google no le aplica.
// Trae también `reto`: la llave del widget de Turnstile si antes de crear le toca pasar la verificación
// anti-robots (reto.ts), o null.
// La decisión de verdad la toma /api/generar; esto solo avisa.
export async function GET(event) {
	const ip = ipDe(event);
	limitar(`ip:${ip}`);
	const usuario = await usuarioOpcional(event.request);
	const uid = usuario?.uid ?? null;
	const cuerpo =
		usuario && !usuario.anonimo ? { activo: false, conCuenta: true } : { ...cupoDe(db, uid, ip), reto: retoPara(db, uid) };
	return json(cuerpo, { headers: { 'cache-control': 'no-store' } });
}
