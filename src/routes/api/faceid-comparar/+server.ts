import { error, isHttpError, json } from '@sveltejs/kit';
import { FACEID_REALVIS_SPACE, MAX_IMAGEN_BYTES } from '$lib/server/config';
import { faceidFlux3Pro } from '$lib/server/fal';
import { CuotaAgotada, faceid, faceidFlux2, faceidKlein, faceidPulid } from '$lib/server/imagenes';
import { modeloCargado, porQueNoGenera, spaceDeCasilla } from '$lib/server/laboratorio';
import { errorDeSpace, semillaDe, tokenDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';
import { registrarUso } from '$lib/server/uso';

// Comparación de Face ID (solo administradores; banderas «Face ID: comparar con …»).
// multipart cara, pose, prompt, proveedor, modelo ('pulid' | 'flux2' | 'klein' | 'realvis' | 'lab' | 'pro') → { url, segundos }.
// PuLID solo usa la cara; FLUX.2 y Klein reciben las dos fotos como referencia (Klein, además, la
// `proporcion` ancho/alto de la de pose, para su encuadre); 'realvis' es el mismo
// InstantID con RealVisXL de modelo base (FACEID_REALVIS_SPACE); 'lab' es una casilla del laboratorio
// (campo `casilla`, desde 1) y además devuelve `modelo`, el modelo base que dice tener cargado.
// Los InstantID usan la `seed` que mande la página (la misma que la imagen principal), para que lo
// único distinto entre ellos sea el modelo base. Usan la cuota de GPU de la misma cuenta de Hugging
// Face que la imagen de InstantID, pero no gastan crédito del usuario. 'pro' es FLUX.3 Image: también
// recibe las dos fotos y la `proporcion`, pero lo genera fal.ai y lo paga FAL_KEY, no esa cuota.
const TAREAS = { pulid: 'faceid_pulid', flux2: 'faceid_flux2', klein: 'faceid_klein', realvis: 'faceid_realvis', lab: 'faceid_lab' } as const;

export async function POST({ request }) {
	const { uid } = await exigirAdmin(request);
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		error(400, { message: 'Se esperaba un formulario multipart', motivo: 'formato' });
	}
	const modelo = form.get('modelo');
	if (typeof modelo !== 'string' || (modelo !== 'pro' && !Object.hasOwn(TAREAS, modelo))) error(400, { message: 'Modelo desconocido', motivo: 'formato' });
	const cara = form.get('cara');
	const pose = form.get('pose');
	if (!(cara instanceof Blob) || !(pose instanceof Blob) || !cara.size || !pose.size) {
		error(400, { message: 'Faltan las imágenes', motivo: 'imagen' });
	}
	if (cara.size > MAX_IMAGEN_BYTES || pose.size > MAX_IMAGEN_BYTES) {
		error(413, { message: 'Imagen demasiado grande (máximo 10 MB)', motivo: 'imagen' });
	}
	const prompt = validarPrompt(form.get('prompt'));
	if (modelo === 'pro') {
		const inicio = Date.now();
		try {
			const resultado = await faceidFlux3Pro(cara, pose, prompt, Number(form.get('proporcion')));
			const segundos = (Date.now() - inicio) / 1000;
			console.info(`[faceid_flux3pro] ok con fal.ai en ${segundos.toFixed(1)}s`);
			return json({ ...resultado, segundos });
		} catch (e) {
			if (isHttpError(e)) throw e; // falta FAL_KEY
			errorDeSpace(e, 'faceid_flux3pro', 'fal.ai');
		}
	}
	const proveedor = form.get('proveedor');
	const token = tokenDe(proveedor);
	const tarea = TAREAS[modelo as keyof typeof TAREAS];
	const seed = semillaDe(form.get('seed'));
	// La casilla del laboratorio: si su Space no existe o se está reiniciando, se dice sin esperar.
	const space = modelo === 'lab' ? spaceDeCasilla(form.get('casilla')) : null;
	if (space) {
		const motivo = await porQueNoGenera(space);
		if (motivo) error(503, { message: motivo, motivo: 'lab' });
	}

	const inicio = Date.now();
	try {
		let resultado: { url: string; modelo?: string | null };
		if (modelo === 'pulid') resultado = await faceidPulid(cara, prompt, token);
		else if (modelo === 'flux2') resultado = await faceidFlux2(cara, pose, prompt, token);
		else if (modelo === 'klein') resultado = await faceidKlein(cara, pose, prompt, token, Number(form.get('proporcion')));
		else if (modelo === 'realvis') resultado = await faceid(cara, pose, prompt, seed, token, FACEID_REALVIS_SPACE());
		else {
			// El modelo se pregunta a la par: no usa GPU ni cola.
			const [imagen, base] = await Promise.all([faceid(cara, pose, prompt, seed, token, space!), modeloCargado(space!)]);
			resultado = { ...imagen, modelo: base?.modelo ?? null };
		}
		const segundos = (Date.now() - inicio) / 1000;
		console.info(`[${tarea}] ok con ${proveedor} en ${segundos.toFixed(1)}s${space ? ` (${space})` : ''}`);
		registrarUso(proveedor, tarea, 'ok', uid, segundos);
		return json({ ...resultado, segundos });
	} catch (e) {
		registrarUso(proveedor, tarea, e instanceof CuotaAgotada ? 'cuota' : 'error', uid, (Date.now() - inicio) / 1000);
		errorDeSpace(e, tarea, proveedor);
	}
}
