import { error, json } from '@sveltejs/kit';
import { FACEID_REALVIS_SPACE, MAX_IMAGEN_BYTES } from '$lib/server/config';
import { CuotaAgotada, faceid, faceidFlux2, faceidPulid } from '$lib/server/imagenes';
import { errorDeSpace, tokenDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';
import { registrarUso } from '$lib/server/uso';

// Comparación de Face ID (solo administradores; banderas «Face ID: comparar con …»).
// multipart cara, pose, prompt, proveedor, modelo ('pulid' | 'flux2' | 'realvis') → { url }.
// PuLID solo usa la cara; FLUX.2 recibe las dos fotos como referencia; 'realvis' es el mismo
// InstantID con RealVisXL de modelo base (FACEID_REALVIS_SPACE). Usan la cuota de GPU de la misma
// cuenta de Hugging Face que la imagen de InstantID, pero no gastan crédito del usuario.
const TAREAS = { pulid: 'faceid_pulid', flux2: 'faceid_flux2', realvis: 'faceid_realvis' } as const;

export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		error(400, { message: 'Se esperaba un formulario multipart', motivo: 'formato' });
	}
	const modelo = form.get('modelo');
	if (modelo !== 'pulid' && modelo !== 'flux2' && modelo !== 'realvis') error(400, { message: 'Modelo desconocido', motivo: 'formato' });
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
	const tarea = TAREAS[modelo];

	const inicio = Date.now();
	try {
		const resultado =
			modelo === 'pulid'
				? await faceidPulid(cara, prompt, token)
				: modelo === 'flux2'
					? await faceidFlux2(cara, pose, prompt, token)
					: await faceid(cara, pose, prompt, Math.floor(Math.random() * 2147483647), token, FACEID_REALVIS_SPACE());
		const segundos = (Date.now() - inicio) / 1000;
		console.info(`[${tarea}] ok con ${proveedor} en ${segundos.toFixed(1)}s`);
		registrarUso(proveedor, tarea, 'ok', uid, segundos);
		return json(resultado);
	} catch (e) {
		registrarUso(proveedor, tarea, e instanceof CuotaAgotada ? 'cuota' : 'error', uid, (Date.now() - inicio) / 1000);
		errorDeSpace(e, tarea, proveedor);
	}
}
