import { error, json } from '@sveltejs/kit';
import { MAX_IMAGEN_BYTES } from '$lib/server/config';
import { estiloDe, faceid } from '$lib/server/imagenes';
import { conCuenta, semillaDe, validarPrompt } from '$lib/server/rutas';
import { exigirSesion } from '$lib/server/sesion';

// multipart cara, pose, prompt, proveedor → { url (data URL), proveedor, segundos } con InstantID. El
// `proveedor` que llega es la cuenta por la que se sugiere empezar; el que regresa, la que se usó (ver conCuenta).
// `seed` es opcional: la manda la página cuando compara modelos, para usar la misma en todos. `estilo`
// también: 'manga', 'oleo' o 'anime' (bandera «InstantID: con estilo o libre»); sin él, sale como diga el prompt.
// Ojo: adapter-node acepta cuerpos de hasta 512 KB salvo que BODY_SIZE_LIMIT diga otra cosa
// (el deploy lo sube a 25M; nginx también tiene su client_max_body_size).
export async function POST({ request }) {
	const uid = await exigirSesion(request);
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		error(400, { message: 'Se esperaba un formulario multipart', motivo: 'formato' });
	}
	const cara = form.get('cara');
	const pose = form.get('pose');
	if (!(cara instanceof Blob) || !(pose instanceof Blob) || !cara.size || !pose.size) {
		error(400, { message: 'Faltan las imágenes', motivo: 'imagen' });
	}
	if (cara.size > MAX_IMAGEN_BYTES || pose.size > MAX_IMAGEN_BYTES) {
		error(413, { message: 'Imagen demasiado grande (máximo 10 MB)', motivo: 'imagen' });
	}
	const prompt = validarPrompt(form.get('prompt'));
	const seed = semillaDe(form.get('seed'));
	const estilo = estiloDe(form.get('estilo'));

	const { resultado, proveedor, segundos } = await conCuenta({ preferida: form.get('proveedor'), tarea: 'faceid', uid }, (token) =>
		faceid(cara, pose, prompt, seed, token, { estilo })
	);
	return json({ ...resultado, proveedor, segundos });
}
