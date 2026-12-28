// Prueba «Famosos con Face ID»: lo que hace falta para la imagen de un famoso. La foto, que se usa como cara
// en InstantID, la da famouset (API propia, que la saca de Wikimedia Commons con su autor y su licencia); y el
// prompt, en inglés, con su nombre o con una descripción en su lugar.
import { error } from '@sveltejs/kit';
import { FAMOUSET_API } from './config';
import { clasificar, quitarNombre, traducirPrompt, type NoSeUsa } from './openai';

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

type Preparado = { famoso: Famoso; foto: Blob; prompt: string };

export function validarNombre(valor: unknown): string {
	const nombre = typeof valor === 'string' ? valor.trim() : '';
	if (!nombre || nombre.length > 100) error(400, { message: 'Falta el nombre del famoso', motivo: 'formato' });
	return nombre;
}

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
async function buscarFamoso(nombre: string): Promise<{ famoso: Famoso; foto: Blob }> {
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

// Con contenido explícito no se hace, y eso lo revisa el servidor, con el prompt como lo escribió la persona:
// se trata de la cara de personas reales. Si no se pudo revisar, tampoco.
async function exigirApto(prompt: string): Promise<void> {
	const revision = await clasificar(prompt);
	if (!revision.ok) error(503, { message: 'No se pudo revisar el prompt con OpenAI, y sin eso no se usa la cara de un famoso.', motivo: 'famoso' });
	if (revision.labels.includes('explicit')) error(422, { message: 'Con contenido explícito no se usa la cara de un famoso.', motivo: 'famoso' });
}

/** Lo que hace falta para su imagen, con el nombre en el prompt. */
export async function prepararConNombre(prompt: string, nombre: string): Promise<Preparado> {
	await exigirApto(prompt);
	// El modelo de InstantID (SDXL) entiende mucho mejor el inglés. Si no se puede, va el prompt tal cual.
	const [{ famoso, foto }, ingles] = await Promise.all([buscarFamoso(nombre), traducirPrompt(prompt)]);
	return { famoso, foto, prompt: ingles.prompt ?? prompt };
}

const NO_SE_USA: Record<NoSeUsa, (nombre: string) => string> = {
	contenido: (nombre) => `${nombre} es una persona real, y en una escena así no se usa su cara.`,
	menor: () => 'No se usan caras de menores de edad, ni la de un famoso de niño o adolescente.',
	no_aparece: (nombre) => `Aquí solo se menciona a ${nombre}, no sale en la imagen, así que no se usa su cara.`
};

// Los últimos prompts sin nombre, un rato: así la imagen del famoso sale con el mismo que recibió FLUX.2, y
// sin volver a pedir la foto ni a consultar a OpenAI.
const GUARDADO_MS = 10 * 60_000;
const MAX_GUARDADOS = 20;
const guardados = new Map<string, Preparado & { hasta: number }>();
const claveDe = (prompt: string, nombre: string) => `${nombre}\n${prompt}`;

/**
 * Cambia el nombre por una descripción sacada de la foto. Con `falla` no se pudo: las imágenes van con el
 * nombre. Lanza (motivo 'famoso') si con ese prompt no debe hacerse la del famoso.
 */
export async function cambiarNombre(prompt: string, nombre: string): Promise<Preparado | { prompt: null; falla: string }> {
	const describir = async () => {
		const { famoso, foto } = await buscarFamoso(nombre);
		const nombres = new Set([nombre, famoso.nombre, famoso.personaje].filter((n) => n !== null));
		return { famoso, foto, ...(await quitarNombre(prompt, [...nombres], foto)) };
	};
	const [descrito] = await Promise.all([describir(), exigirApto(prompt)]);
	if (descrito.noSeUsa) error(422, { message: NO_SE_USA[descrito.noSeUsa](descrito.famoso.nombre), motivo: 'famoso' });
	if (descrito.prompt === null) return { prompt: null, falla: descrito.error };

	const { famoso, foto, prompt: sinNombre } = descrito;
	const clave = claveDe(prompt, nombre);
	guardados.delete(clave);
	for (const [otra, g] of guardados) if (g.hasta < Date.now() || guardados.size >= MAX_GUARDADOS) guardados.delete(otra);
	guardados.set(clave, { famoso, foto, prompt: sinNombre, hasta: Date.now() + GUARDADO_MS });
	return { famoso, foto, prompt: sinNombre };
}

/** Lo que hace falta para su imagen, con el prompt sin el nombre: el mismo que ya recibió FLUX.2. */
export async function prepararSinNombre(prompt: string, nombre: string): Promise<Preparado> {
	const guardado = guardados.get(claveDe(prompt, nombre));
	if (guardado && guardado.hasta > Date.now()) return guardado;
	const r = await cambiarNombre(prompt, nombre);
	if (r.prompt === null) error(503, { message: `No se pudo quitar el nombre del prompt (${r.falla}). Intenta de nuevo.`, motivo: 'famoso' });
	return r;
}
