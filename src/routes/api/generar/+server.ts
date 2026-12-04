import { json } from '@sveltejs/kit';
import { CuotaAgotada, generar } from '$lib/server/imagenes';
import { errorDeSpace, leerJson, tokenDe, validarPrompt } from '$lib/server/rutas';
import { exigirSesion } from '$lib/server/sesion';
import { registrarUso } from '$lib/server/uso';

// { prompt, seed, randomize_seed, proveedor } → { url, seed } con FLUX.2 y el token del proveedor.
// Si el proveedor se quedó sin cuota responde 429 con motivo 'cuota_gpu'.
export async function POST({ request }) {
	const uid = await exigirSesion(request);
	const datos = await leerJson(request);
	const prompt = validarPrompt(datos.prompt);
	const token = tokenDe(datos.proveedor);
	const seed = Number.isInteger(datos.seed) && (datos.seed as number) >= 0 ? (datos.seed as number) : 0;
	const aleatoria = datos.randomize_seed !== false;

	const inicio = Date.now();
	try {
		const resultado = await generar(prompt, seed, aleatoria, token);
		const segundos = (Date.now() - inicio) / 1000;
		console.info(`[generar] ok con ${datos.proveedor} en ${segundos.toFixed(1)}s`);
		registrarUso(datos.proveedor, 'generar', 'ok', uid, segundos);
		return json(resultado);
	} catch (e) {
		registrarUso(datos.proveedor, 'generar', e instanceof CuotaAgotada ? 'cuota' : 'error', uid, (Date.now() - inicio) / 1000);
		errorDeSpace(e, 'generar', datos.proveedor);
	}
}
