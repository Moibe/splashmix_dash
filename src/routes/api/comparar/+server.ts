import { json } from '@sveltejs/kit';
import { generarFlux3 } from '$lib/server/imagenes';
import { conCuenta, leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// { prompt, seed, randomize_seed, proveedor, modo } → { url, seed, prompt, proveedor } con FLUX.3 Image
// Klein: la segunda imagen de la comparación con FLUX.2 (bandera «Comparar con FLUX.3»). Solo
// administradores. modo 'tal_cual' = que su Space no reescriba el prompt (ver conCajaTalCual); cualquier
// otro, sí. Usa la cuota de GPU de una cuenta de Hugging Face, como la imagen de FLUX.2 (ver conCuenta),
// pero no gasta crédito del usuario.
export async function POST(event) {
	const { uid } = await exigirAdmin(event.request);
	const datos = await leerJson(event.request);
	const prompt = validarPrompt(datos.prompt);
	const seed = Number.isInteger(datos.seed) && (datos.seed as number) >= 0 ? (datos.seed as number) : 0;
	const aleatoria = datos.randomize_seed !== false;
	const talCual = datos.modo === 'tal_cual';

	const { resultado, proveedor } = await conCuenta({ preferida: datos.proveedor, tarea: 'flux3', uid }, (token) =>
		generarFlux3(prompt, seed, aleatoria, token, talCual)
	);
	return json({ ...resultado, proveedor });
}
