import { json } from '@sveltejs/kit';
import { cambiarNombre, validarNombre } from '$lib/server/famosos';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Prueba «Famosos con Face ID» (solo administradores), antes de crear nada: el prompt en inglés con una
// descripción del famoso, sacada de la foto que da famouset, en lugar de su nombre. Es el que recibe FLUX.2, y
// después /api/famoso usa el mismo (con `sinNombre: true`).
// { prompt, nombre } → { prompt }, o { prompt: null, falla } si no se pudo quitar: las imágenes van con el
// nombre. Error con motivo 'famoso' si con ese prompt no se hace la del famoso (no hay foto, es un personaje
// dibujado, o la escena no es para poner a una persona real).
export async function POST({ request }) {
	await exigirAdmin(request);
	const datos = await leerJson(request);
	const r = await cambiarNombre(validarPrompt(datos.prompt), validarNombre(datos.nombre));
	return json(r.prompt === null ? { prompt: null, falla: r.falla } : { prompt: r.prompt });
}
