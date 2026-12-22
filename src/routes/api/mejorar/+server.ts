import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { anotarConsulta, ipDe } from '$lib/server/gratis';
import { mejorarPrompt } from '$lib/server/openai';
import { exigirReto } from '$lib/server/reto';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// { prompt } → { ok, prompt }: el prompt reescrito por OpenAI con más detalle visual, para crear la
// imagen con él (bandera «Mejorar el prompt con OpenAI»). Con ok: false la página crea con el original.
// Sin cuenta, cada consulta cuenta contra los topes de gratis.ts.
export async function POST(event) {
	const { uid, anonimo } = await exigirUsuario(event.request, { anonimo: true });
	const { prompt } = await leerJson(event.request);
	const texto = validarPrompt(prompt);
	if (anonimo) {
		exigirReto(db, uid);
		anotarConsulta(db, uid, ipDe(event), 'mejorar');
	}
	return json(await mejorarPrompt(texto));
}
