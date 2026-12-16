// Anota cada llamada a un Space hecha con el token de una cuenta (tabla uso_token).
// Nunca lanza: si la bitácora falla, la generación sigue.
import { db } from './db';
import { usoToken } from './db/schema';

export function registrarUso(
	proveedor: unknown,
	tarea: 'generar' | 'faceid' | 'flux3' | 'faceid_pulid' | 'faceid_flux2' | 'faceid_klein' | 'faceid_realvis' | 'faceid_lab',
	resultado: 'ok' | 'cuota' | 'error',
	uid: string,
	segundos: number
) {
	try {
		db.insert(usoToken)
			.values({
				proveedor: String(proveedor).trim().toLowerCase().slice(0, 40),
				tarea,
				resultado,
				uid,
				segundos: Math.round(segundos * 10) / 10
			})
			.run();
	} catch (e) {
		console.warn('[uso] no se pudo anotar:', (e as Error).message);
	}
}
