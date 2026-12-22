import { error, json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { anotarConsulta, ipDe } from '$lib/server/gratis';
import { mejorarPrompt, traducirPrompt } from '$lib/server/openai';
import { exigirReto } from '$lib/server/reto';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// { prompt, modo? } → { ok, prompt }: el prompt que da OpenAI para crear la imagen con él.
// modo 'mejorar' (por omisión): reescrito con más detalle visual, en inglés (bandera «Mejorar el prompt
// con OpenAI»). modo 'traducir': el mismo prompt en inglés, sin agregarle nada (bandera «Traducir el
// prompt al inglés»). Con ok: false la página crea con el original.
// Sin cuenta, cada consulta cuenta contra los topes de gratis.ts.
export async function POST(event) {
	const { uid, anonimo } = await exigirUsuario(event.request, { anonimo: true });
	const { prompt, modo = 'mejorar' } = await leerJson(event.request);
	const texto = validarPrompt(prompt);
	if (modo !== 'mejorar' && modo !== 'traducir') error(400, { message: 'Modo desconocido', motivo: 'formato' });
	if (anonimo) {
		exigirReto(db, uid);
		anotarConsulta(db, uid, ipDe(event), 'mejorar');
	}
	return json(modo === 'traducir' ? await traducirPrompt(texto) : await mejorarPrompt(texto));
}
