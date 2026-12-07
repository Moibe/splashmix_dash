import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { cupoDe, ipDe } from '$lib/server/gratis';
import { limitar, usuarioOpcional } from '$lib/server/sesion';

// Cuántas imágenes gratis le quedan a quien usa la app sin cuenta, para que la página lo diga antes
// de que escriba. Atiende sin sesión (quien acaba de llegar todavía no la tiene) y con la sesión
// anónima (entonces descuenta también las que ya usó). A una cuenta de Google no le aplica.
// La decisión de verdad la toma /api/generar; esto solo avisa.
export async function GET(event) {
	const ip = ipDe(event);
	limitar(`ip:${ip}`);
	const usuario = await usuarioOpcional(event.request);
	const cuerpo = usuario && !usuario.anonimo ? { activo: false, conCuenta: true } : cupoDe(db, usuario?.uid ?? null, ip);
	return json(cuerpo, { headers: { 'cache-control': 'no-store' } });
}
