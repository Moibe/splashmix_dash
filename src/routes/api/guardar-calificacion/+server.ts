import { error, json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { creacion } from '$lib/server/db/schema';
import { entero } from '$lib/server/campos';
import { leerJson } from '$lib/server/rutas';
import { exigirSesion } from '$lib/server/sesion';

// { id, calificacion } → guarda las estrellas (1 a 5) en una generación del propio usuario.
export async function POST({ request }) {
	const uid = await exigirSesion(request, { anonimo: true });
	const d = await leerJson(request);
	const id = entero(d.id);
	const calificacion = entero(d.calificacion);
	if (id === null || calificacion === null || calificacion < 0 || calificacion > 5) {
		error(400, { message: 'Se esperaba { id, calificacion } con calificación de 0 a 5', motivo: 'formato' });
	}
	const filas = await db
		.update(creacion)
		.set({ calificacion })
		.where(and(eq(creacion.id, id), eq(creacion.uid, uid)))
		.returning({ id: creacion.id });
	if (!filas.length) error(404, { message: 'Ese registro no existe o no es tuyo', motivo: 'registro' });
	return json({ success: true });
}
