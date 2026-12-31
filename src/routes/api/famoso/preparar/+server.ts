import { json } from '@sveltejs/kit';
import { cambiarNombres, validarNombres } from '$lib/server/famosos';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Prueba «Famosos con Face ID» (solo administradores), antes de crear nada: el prompt en inglés con una
// descripción de cada famoso (uno o dos), sacada de la foto que da famouset, en lugar de su nombre. Con dos dice
// además quién va a la izquierda y quién a la derecha. Es el que recibe FLUX.2, y después /api/famoso usa el mismo
// (con `sinNombre: true`).
// { prompt, nombres } → { prompt, nombres, aviso }, o { prompt: null, falla } si no se pudieron quitar: las imágenes
// van con los nombres. `nombres` son los que salen en la imagen: si a uno de los dos solo se le menciona, queda el
// otro y `aviso` lo dice. Error con motivo 'famoso' si con ese prompt no se hace la de los famosos (no hay foto, es
// un personaje dibujado, o la escena no es para poner a una persona real).
export async function POST({ request }) {
	await exigirAdmin(request);
	const datos = await leerJson(request);
	const nombres = validarNombres(datos.nombres);
	const r = await cambiarNombres(validarPrompt(datos.prompt), nombres);
	if (r.prompt === null) return json({ prompt: null, falla: r.falla });
	return json({ prompt: r.prompt, nombres: nombres.filter((n) => r.personas.some((p) => p.nombre === n)), aviso: r.aviso });
}
