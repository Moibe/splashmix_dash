// La foto de un famoso, para usarla como cara en InstantID: la da famouset (API propia, que la saca de
// Wikimedia Commons con su autor y su licencia).
import { error } from '@sveltejs/kit';
import { FAMOUSET_API } from './config';

// La primera vez que famouset busca a un personaje puede tardar unos 10 segundos; después sale al instante.
const ESPERA_MS = 30_000;

export type Famoso = {
	nombre: string;
	descripcion: string | null;
	// Si se buscó a un personaje (James Bond), su nombre; `nombre` es el de quien lo interpreta.
	personaje: string | null;
	foto_url: string;
	autor: string | null;
	licencia: string | null;
	licencia_url: string | null;
	fuente_url: string;
};

type Respuesta = Omit<Famoso, 'personaje'> & { personaje: { nombre: string; voz: boolean } | null };

async function pedir(ruta: string, nombre: string): Promise<Response> {
	let r: Response;
	try {
		r = await fetch(`${FAMOUSET_API()}${ruta}?${new URLSearchParams({ nombre })}`, { signal: AbortSignal.timeout(ESPERA_MS) });
	} catch (e) {
		console.warn(`[famoso] famouset no contestó: ${(e as Error).message}`);
		error(503, { message: 'famouset no contestó. Intenta de nuevo en un rato.', motivo: 'famoso' });
	}
	if (r.status === 404) error(404, { message: `famouset no encontró una foto de «${nombre}».`, motivo: 'famoso' });
	if (!r.ok) {
		console.warn(`[famoso] famouset contestó ${r.status}`);
		error(503, { message: `famouset no pudo dar la foto (HTTP ${r.status}). Intenta de nuevo en un rato.`, motivo: 'famoso' });
	}
	return r;
}

/**
 * Quién es y su foto. Lanza (con motivo 'famoso' y un texto que se puede enseñar) si no hay foto o si es un
 * personaje dibujado: ahí famouset da la foto de quien le pone la voz, y esa cara no es la del personaje.
 */
export async function buscarFamoso(nombre: string): Promise<{ famoso: Famoso; foto: Blob }> {
	const d = (await (await pedir('/foto', nombre)).json()) as Respuesta;
	if (d.personaje?.voz) {
		error(422, {
			message: `«${d.personaje.nombre}» es un personaje dibujado: famouset da la foto de quien le pone la voz (${d.nombre}), así que aquí no se usa.`,
			motivo: 'famoso'
		});
	}
	const foto = await (await pedir('/foto/imagen', nombre)).blob();
	const { descripcion, foto_url, autor, licencia, licencia_url, fuente_url } = d;
	return {
		famoso: { nombre: d.nombre, descripcion, personaje: d.personaje?.nombre ?? null, foto_url, autor, licencia, licencia_url, fuente_url },
		foto
	};
}
