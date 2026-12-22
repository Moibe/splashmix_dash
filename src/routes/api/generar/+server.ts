import { isHttpError, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { apartarImagen, cerrarImagen, cupoDe, ipDe } from '$lib/server/gratis';
import { generar } from '$lib/server/imagenes';
import { exigirReto } from '$lib/server/reto';
import { conCuenta, leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// { prompt, seed, randomize_seed, proveedor } → { url, seed, proveedor } con FLUX.2. El `proveedor` que
// llega es la cuenta de Hugging Face por la que se sugiere empezar; el que regresa, la que se usó.
// Si a ninguna le alcanza la cuota responde 429 con motivo 'sin_gpu' (ver conCuenta).
// Sin cuenta (sesión anónima) la imagen sale de las gratis (ver gratis.ts): se aparta antes de llamar
// al Space y la respuesta trae además { gratis }, lo que le queda. Si está activa la verificación
// anti-robots (reto.ts), antes tuvo que pasarla.
// `reescribir: true`: que el Space de FLUX.2 mejore el prompt antes de crear (su «prompt upsampling»).
// Lo pide la página según la bandera «Mejorar el prompt antes de crear» o la comparación «Los dos lo
// reescriben». Se atiende para cualquiera: corre con la llave del propio Space, no con la cuota de la
// cuenta, y no cuesta dinero.
export async function POST(event) {
	const { uid, anonimo } = await exigirUsuario(event.request, { anonimo: true });
	const datos = await leerJson(event.request);
	const prompt = validarPrompt(datos.prompt);
	const seed = Number.isInteger(datos.seed) && (datos.seed as number) >= 0 ? (datos.seed as number) : 0;
	const aleatoria = datos.randomize_seed !== false;
	const reescribir = datos.reescribir === true;
	if (anonimo) exigirReto(db, uid);
	const ip = anonimo ? ipDe(event) : '';
	const apartada = anonimo ? apartarImagen(db, uid, ip) : null;

	try {
		const { resultado, proveedor } = await conCuenta(
			{ preferida: datos.proveedor, tarea: 'generar', uid, nota: anonimo ? ' (gratis, sin cuenta)' : '' },
			(token) => generar(prompt, seed, aleatoria, token, reescribir)
		);
		if (apartada === null) return json({ ...resultado, proveedor });
		cerrarImagen(db, apartada, 'ok');
		return json({ ...resultado, proveedor, gratis: cupoDe(db, uid, ip) });
	} catch (e) {
		if (apartada !== null) cerrarImagen(db, apartada, isHttpError(e, 429) ? 'cuota' : 'error');
		throw e;
	}
}
