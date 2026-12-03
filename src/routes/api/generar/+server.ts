import { json } from '@sveltejs/kit';
import { generar } from '$lib/server/imagenes';
import { errorDeSpace, leerJson, tokenDe, validarPrompt } from '$lib/server/rutas';
import { exigirSesion } from '$lib/server/sesion';

// { prompt, seed, randomize_seed, proveedor } → { url, seed } con FLUX.2 y el token del proveedor.
// Si el proveedor se quedó sin cuota responde 429 con motivo 'cuota_gpu'.
export async function POST({ request }) {
	await exigirSesion(request);
	const datos = await leerJson(request);
	const prompt = validarPrompt(datos.prompt);
	const token = tokenDe(datos.proveedor);
	const seed = Number.isInteger(datos.seed) && (datos.seed as number) >= 0 ? (datos.seed as number) : 0;
	const aleatoria = datos.randomize_seed !== false;

	const inicio = Date.now();
	try {
		const resultado = await generar(prompt, seed, aleatoria, token);
		console.info(`[generar] ok con ${datos.proveedor} en ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
		return json(resultado);
	} catch (e) {
		errorDeSpace(e, 'generar', datos.proveedor);
	}
}
