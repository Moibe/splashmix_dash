import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { ipDe } from '$lib/server/gratis';
import { pasarReto } from '$lib/server/reto';
import { leerJson } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// { token } → { ok }. La sesión anónima entrega el token del widget de Turnstile; si Cloudflare lo da
// por bueno, el visitante queda anotado y ya puede usar sus imágenes gratis. 403 `motivo: "reto"` si no.
// A una cuenta de Google no le aplica.
export async function POST(event) {
	const { uid, anonimo } = await exigirUsuario(event.request, { anonimo: true });
	if (anonimo) {
		const { token } = await leerJson(event.request);
		await pasarReto(db, uid, ipDe(event), token);
	}
	return json({ ok: true });
}
