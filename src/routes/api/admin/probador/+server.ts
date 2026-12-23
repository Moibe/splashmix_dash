import { error, json } from '@sveltejs/kit';
import { estadoProbador, MAX_INTENTOS, MAX_VECES, probar } from '$lib/server/probador';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Pestaña «Probador» de /admin: cómo etiquetan hoy un prompt el clasificador y el detector de estilos.
// GET dice con qué modelo se consulta, si hay clave de OpenAI y las instrucciones como están.
export async function GET({ request }) {
	await exigirAdmin(request);
	return json(estadoProbador());
}

// { prompts: string[], veces } → por cada prompt, lo que contestaron el clasificador y el detector de
// estilos en cada intento, con lo que tardaron. No crea imágenes ni anota en la bitácora.
export async function POST({ request }) {
	await exigirAdmin(request);
	const datos = await leerJson(request);
	const veces = datos.veces === undefined ? 1 : datos.veces;
	if (typeof veces !== 'number' || !Number.isInteger(veces) || veces < 1 || veces > MAX_VECES) {
		error(400, { message: `Las veces por prompt van de 1 a ${MAX_VECES}`, motivo: 'formato' });
	}
	const lista = datos.prompts;
	if (!Array.isArray(lista) || lista.length === 0 || lista.length * veces > MAX_INTENTOS) {
		error(400, { message: `Cada petición prueba de 1 a ${MAX_INTENTOS} intentos (prompts × veces)`, motivo: 'formato' });
	}
	const prompts = lista.map(validarPrompt);
	const inicio = Date.now();
	const respuesta = await probar(prompts, veces);
	console.info(`[probador] ${prompts.length} prompt(s) × ${veces} en ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
	return json(respuesta);
}
