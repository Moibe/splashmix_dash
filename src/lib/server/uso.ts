// Anota cada llamada a un Space hecha con el token de una cuenta (tabla uso_token).
// Nunca lanza: si la bitácora falla, la generación sigue.
import { db } from './db';
import { usoToken } from './db/schema';

export type Tarea = 'generar' | 'faceid' | 'flux3' | 'faceid_pulid' | 'faceid_flux2' | 'faceid_klein' | 'faceid_realvis' | 'faceid_lab' | 'faceid_duo' | 'famoso';

export function registrarUso(
	proveedor: string,
	tarea: Tarea,
	resultado: 'ok' | 'cuota' | 'error',
	uid: string,
	segundos: number
) {
	try {
		db.insert(usoToken)
			.values({
				proveedor,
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
