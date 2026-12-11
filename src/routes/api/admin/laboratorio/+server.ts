import { error, json } from '@sveltejs/kit';
import { HF_LAB_TOKEN } from '$lib/server/config';
import { cambiarModelo, estadoLaboratorio, reiniciar } from '$lib/server/laboratorio';
import { leerJson } from '$lib/server/rutas';
import { exigirAdmin } from '$lib/server/sesion';

// Pestaña «Laboratorio» de /admin: las casillas de InstantID, con su etapa, el modelo que se les pidió
// y el que dicen tener cargado.
export async function GET({ request }) {
	await exigirAdmin(request);
	return json({ tieneToken: Boolean(HF_LAB_TOKEN()), casillas: await estadoLaboratorio() });
}

// { casilla, modelo } cambia el modelo base de una casilla (su Space se reinicia y baja el nuevo).
// { casilla, accion: 'reiniciar' } solo la reinicia.
export async function POST({ request }) {
	await exigirAdmin(request);
	const datos = await leerJson(request);
	if (datos.accion === 'reiniciar') {
		await reiniciar(datos.casilla);
		console.info(`[laboratorio] casilla ${datos.casilla} reiniciada`);
		return json({ ok: true });
	}
	if (datos.accion !== undefined) error(400, { message: 'Acción desconocida', motivo: 'formato' });
	const resultado = await cambiarModelo(datos.casilla, datos.modelo);
	console.info(`[laboratorio] casilla ${datos.casilla} → ${resultado.modelo} (${resultado.variante ?? 'sin variante'})`);
	return json(resultado);
}
