import { error, isHttpError, json } from '@sveltejs/kit';
import { generarFlux3Pro } from '$lib/server/fal';
import { mensajeDe } from '$lib/server/imagenes';
import { leerJson, motivoDeSpace, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// { prompt, modo } → { url, modelo, prompt } con FLUX.3 Image por fal.ai: la tercera imagen de la
// comparación (bandera «Comparar también con FLUX.3 Image»). Solo administradores. Lo paga la cuenta
// de fal.ai de FAL_KEY, no la cuota de Hugging Face. modo 'reescrito' = con su expansión de prompt.
export async function POST(event) {
	await exigirAdmin(event.request);
	const datos = await leerJson(event.request);
	const prompt = validarPrompt(datos.prompt);
	const inicio = Date.now();
	try {
		const resultado = await generarFlux3Pro(prompt, datos.modo === 'reescrito');
		console.info(`[flux3pro] ok con ${resultado.modelo} en ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
		return json(resultado);
	} catch (e) {
		// Los error() de SvelteKit (falta FAL_KEY) pasan tal cual.
		if (isHttpError(e)) throw e;
		const mensaje = mensajeDe(e).slice(0, 300);
		console.warn(`[flux3pro] falló: ${mensaje.slice(0, 200)}`);
		error(502, { message: mensaje, motivo: motivoDeSpace(mensaje) });
	}
}
