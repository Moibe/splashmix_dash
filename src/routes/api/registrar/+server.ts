import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { creacion } from '$lib/server/db/schema';
import { entero, numero, texto } from '$lib/server/campos';
import { mejoraValida } from '$lib/mejora';
import { MAX_PROMPT } from '$lib/server/config';
import { limitarRegistros } from '$lib/server/gratis';
import { leerJson } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// Registra una generación (o un error de generación). Responde { data: { id } }: la página usa
// ese id para guardar después la calificación. Las de quien usa las imágenes gratis sin cuenta se
// anotan sin correo y con el nombre "Sin cuenta", y solo unas cuantas por visitante.
// `mejora` y `prompt_mejorado`: cómo se mejoró el prompt antes de crear y el texto que dio OpenAI
// (ver $lib/mejora.js); `prompt` es siempre lo que escribió la persona.
// `personajes`: los que nombró el clasificador ("Goku, Vegeta"), cuando se le pregunta cuáles son.
export async function POST({ request }) {
	const { uid, email, anonimo } = await exigirUsuario(request, { anonimo: true });
	if (anonimo) limitarRegistros(db, uid);
	const d = await leerJson(request);
	const [fila] = await db
		.insert(creacion)
		.values({
			uid,
			correo: email,
			displayName: anonimo ? 'Sin cuenta' : texto(d.display_name, 255),
			pais: texto(d.pais, 100),
			usos: entero(d.usos),
			ritmo: numero(d.ritmo),
			prompt: texto(d.prompt, 4000),
			promptType: texto(d.prompt_type, 255),
			promptEval: texto(d.prompt_eval, 500),
			personajes: texto(d.personajes, 500),
			estilo: texto(d.estilo, 500),
			estiloAgregado: texto(d.estilo_agregado, 255),
			proveedor: texto(d.proveedor, 40),
			seed: entero(d.seed),
			mejora: mejoraValida(d.mejora),
			promptMejorado: texto(d.prompt_mejorado, MAX_PROMPT)
		})
		.returning({ id: creacion.id });
	return json({ success: true, data: { id: fila.id } });
}
