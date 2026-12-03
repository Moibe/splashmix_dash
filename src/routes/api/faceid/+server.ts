import { error, json } from '@sveltejs/kit';
import { MAX_IMAGEN_BYTES } from '$lib/server/config';
import { faceid } from '$lib/server/imagenes';
import { errorDeSpace, tokenDe, validarPrompt } from '$lib/server/rutas';
import { exigirSesion } from '$lib/server/sesion';

// multipart cara, pose, prompt, proveedor → { url } (data URL) con InstantID.
// Ojo: adapter-node acepta cuerpos de hasta 512 KB salvo que BODY_SIZE_LIMIT diga otra cosa
// (el deploy lo sube a 25M; nginx también tiene su client_max_body_size).
export async function POST({ request }) {
	await exigirSesion(request);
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
	const proveedor = form.get('proveedor');
	const token = tokenDe(proveedor);

	try {
		return json(await faceid(cara, pose, prompt, Math.floor(Math.random() * 2147483647), token));
	} catch (e) {
		errorDeSpace(e, 'faceid', proveedor);
	}
}
