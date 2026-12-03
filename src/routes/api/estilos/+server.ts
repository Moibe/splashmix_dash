import { json } from '@sveltejs/kit';
import { detectarEstilos } from '$lib/server/openai';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirSesion } from '$lib/server/sesion';

// { prompt } → { ok, estilos }
export async function POST({ request }) {
	await exigirSesion(request);
	const { prompt } = await leerJson(request);
	return json(await detectarEstilos(validarPrompt(prompt)));
}
