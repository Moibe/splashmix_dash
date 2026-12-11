import { json } from '@sveltejs/kit';
import { CuotaAgotada, generarFlux3 } from '$lib/server/imagenes';
import { errorDeSpace, leerJson, tokenDe, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';
import { registrarUso } from '$lib/server/uso';

// { prompt, seed, randomize_seed, proveedor, modo } → { url, seed, prompt } con FLUX.3 Image Klein: la
// segunda imagen de la comparación con FLUX.2 (bandera «Comparar con FLUX.3»). Solo administradores.
// modo 'tal_cual' = que su Space no reescriba el prompt (ver conCajaTalCual); cualquier otro, sí.
// Usa la cuota de GPU de la misma cuenta que la imagen de FLUX.2, pero no gasta crédito del usuario.
export async function POST(event) {
	const { uid } = await exigirAdmin(event.request);
	const datos = await leerJson(event.request);
	const prompt = validarPrompt(datos.prompt);
	const token = tokenDe(datos.proveedor);
	const seed = Number.isInteger(datos.seed) && (datos.seed as number) >= 0 ? (datos.seed as number) : 0;
	const aleatoria = datos.randomize_seed !== false;
	const talCual = datos.modo === 'tal_cual';

	const inicio = Date.now();
	try {
		const resultado = await generarFlux3(prompt, seed, aleatoria, token, talCual);
		const segundos = (Date.now() - inicio) / 1000;
		console.info(`[flux3] ok con ${datos.proveedor} en ${segundos.toFixed(1)}s`);
		registrarUso(datos.proveedor, 'flux3', 'ok', uid, segundos);
		return json(resultado);
	} catch (e) {
		const sinCuota = e instanceof CuotaAgotada;
		registrarUso(datos.proveedor, 'flux3', sinCuota ? 'cuota' : 'error', uid, (Date.now() - inicio) / 1000);
		errorDeSpace(e, 'flux3', datos.proveedor);
	}
}
