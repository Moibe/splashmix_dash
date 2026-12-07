import { json } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { anotarConsulta, ipDe } from '$lib/server/gratis';
import { clasificar } from '$lib/server/openai';
import { exigirReto } from '$lib/server/reto';
import { leerJson, validarPrompt } from '$lib/server/rutas';
import { exigirUsuario } from '$lib/server/sesion';

// { prompt } → { ok, labels, reasons }. Sin cuenta, cada consulta cuenta contra los topes de gratis.ts.
export async function POST(event) {
	const { uid, anonimo } = await exigirUsuario(event.request, { anonimo: true });
	const { prompt } = await leerJson(event.request);
	const texto = validarPrompt(prompt);
	if (anonimo) {
		exigirReto(db, uid);
		anotarConsulta(db, uid, ipDe(event), 'clasificar');
	}
	return json(await clasificar(texto));
}
