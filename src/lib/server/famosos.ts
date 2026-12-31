// Prueba «Famosos con Face ID»: lo que hace falta para la imagen de un famoso, o de dos. Las fotos, que se usan
// como caras en InstantID, las da famouset (API propia, que las saca de Wikimedia Commons con su autor y su
// licencia); y el prompt, en inglés, con sus nombres o con una descripción de cada quien en su lugar.
import { error } from '@sveltejs/kit';
import { FAMOUSET_API } from './config';
import { clasificar, quitarNombres, traducirPrompt, type NoSeUsa, type SinNombres } from './openai';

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

// `nombre` es como viene en el prompt (James Bond); `famoso.nombre`, el de la foto (Sean Connery).
type Persona = { nombre: string; famoso: Famoso; foto: Blob };

// `personas`: una o dos; con dos, la primera va a la izquierda de la imagen y la segunda a la derecha. `aviso`: algo
// que hay que decirle a quien la pidió.
type Preparado = { personas: Persona[]; prompt: string; aviso: string | null };

const MAX_FAMOSOS = 2; // los que caben en el InstantID de dos caras

export function validarNombres(valor: unknown): string[] {
	const nombres = Array.isArray(valor) ? valor.map((n) => (typeof n === 'string' ? n.trim() : '')) : [];
	if (!nombres.length || nombres.length > MAX_FAMOSOS || nombres.some((n) => !n || n.length > 100)) {
		error(400, { message: 'Se esperaba el nombre de uno o de dos famosos', motivo: 'formato' });
	}
	return [...new Set(nombres)];
}

const enLista = new Intl.ListFormat('es'); // «Belinda y Shakira»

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
async function buscarFamoso(nombre: string): Promise<Persona> {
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
		nombre,
		famoso: { nombre: d.nombre, descripcion, personaje: d.personaje?.nombre ?? null, foto_url, autor, licencia, licencia_url, fuente_url },
		foto
	};
}

// Un actor y el personaje que hace («Robert Downey Jr. como Iron Man») son dos nombres de una sola persona: queda el
// que trae a los dos.
async function buscarFamosos(nombres: string[]): Promise<Persona[]> {
	const [a, b] = await Promise.all(nombres.map(buscarFamoso));
	if (!b) return [a];
	const papeles = new Set([a.famoso.personaje, b.famoso.personaje].filter((p) => p !== null));
	if (a.famoso.nombre !== b.famoso.nombre || papeles.size === 2) return [a, b];
	return [b.famoso.personaje ? b : a];
}

// Con contenido explícito no se hace, y eso lo revisa el servidor, con el prompt como lo escribió la persona:
// se trata de la cara de personas reales. Si no se pudo revisar, tampoco.
async function exigirApto(prompt: string): Promise<void> {
	const revision = await clasificar(prompt);
	if (!revision.ok) error(503, { message: 'No se pudo revisar el prompt con OpenAI, y sin eso no se usa la cara de un famoso.', motivo: 'famoso' });
	if (revision.labels.includes('explicit')) error(422, { message: 'Con contenido explícito no se usa la cara de un famoso.', motivo: 'famoso' });
}

/**
 * Lo que hace falta para su imagen, con los nombres en el prompt. Aquí no se sabe quién va en cada lado: con dos,
 * va a la izquierda el que se nombra primero.
 */
export async function prepararConNombre(prompt: string, nombres: string[]): Promise<Preparado> {
	await exigirApto(prompt);
	// El modelo de InstantID (SDXL) entiende mucho mejor el inglés. Si no se puede, va el prompt tal cual.
	const [personas, ingles] = await Promise.all([buscarFamosos(nombres), traducirPrompt(prompt)]);
	return { personas, prompt: ingles.prompt ?? prompt, aviso: null };
}

const NO_SE_USA: Record<NoSeUsa, (quien: string, dos: boolean) => string> = {
	contenido: (quien, dos) =>
		dos ? `${quien} son personas reales, y en una escena así no se usan sus caras.` : `${quien} es una persona real, y en una escena así no se usa su cara.`,
	menor: () => 'No se usan caras de menores de edad, ni la de un famoso de niño o adolescente.',
	no_aparece: (quien, dos) =>
		`Aquí solo se menciona a ${quien}, ${dos ? 'no salen en la imagen, así que no se usan sus caras' : 'no sale en la imagen, así que no se usa su cara'}.`
};

// Los últimos prompts sin nombre, un rato: así la imagen del famoso sale con el mismo que recibió FLUX.2, y
// sin volver a pedir la foto ni a consultar a OpenAI.
const GUARDADO_MS = 10 * 60_000;
const MAX_GUARDADOS = 20;
const guardados = new Map<string, Preparado & { hasta: number }>();
const claveDe = (prompt: string, nombres: string[]) => [...nombres, prompt].join('\n');

// Las fotos de esas personas y lo que contestó OpenAI, con las dos ya en su lado de la imagen.
async function describir(prompt: string, nombres: string[]): Promise<{ personas: Persona[]; aviso: string | null; respuesta: SinNombres }> {
	const personas = await buscarFamosos(nombres);
	const respuesta = await quitarNombres(
		prompt,
		personas.map(({ nombre, famoso, foto }) => ({ nombres: [...new Set([nombre, famoso.nombre, famoso.personaje].filter((n) => n !== null))], foto }))
	);
	// Si de los dos solo sale uno («Belinda en una película de Tarantino», «Daniel Craig como James Bond»), la imagen
	// se hace con él.
	if (personas.length === 2 && respuesta.noSeUsa === 'no_aparece' && respuesta.ausentes.length === 1) {
		const [ausente] = respuesta.ausentes;
		const sale = personas[1 - ausente];
		const aviso = `Aquí a ${personas[ausente].nombre} solo se le menciona, así que se usa nada más la cara de ${sale.nombre}.`;
		return { ...(await describir(prompt, [sale.nombre])), aviso };
	}
	if (respuesta.prompt !== null && respuesta.izquierda === 1) personas.reverse();
	return { personas, aviso: null, respuesta };
}

/**
 * Cambia los nombres por una descripción sacada de las fotos. Con `falla` no se pudo: las imágenes van con los
 * nombres. Lanza (motivo 'famoso') si con ese prompt no debe hacerse la de los famosos.
 */
export async function cambiarNombres(prompt: string, nombres: string[]): Promise<Preparado | { prompt: null; falla: string }> {
	const [{ personas, aviso, respuesta }] = await Promise.all([describir(prompt, nombres), exigirApto(prompt)]);
	if (respuesta.noSeUsa) {
		const quien = enLista.format(personas.map((p) => p.famoso.nombre));
		error(422, { message: NO_SE_USA[respuesta.noSeUsa](quien, personas.length === 2), motivo: 'famoso' });
	}
	if (respuesta.prompt === null) return { prompt: null, falla: respuesta.error };

	const preparado = { personas, prompt: respuesta.prompt, aviso };
	const clave = claveDe(prompt, nombres);
	guardados.delete(clave);
	for (const [otra, g] of guardados) if (g.hasta < Date.now() || guardados.size >= MAX_GUARDADOS) guardados.delete(otra);
	guardados.set(clave, { ...preparado, hasta: Date.now() + GUARDADO_MS });
	return preparado;
}

/** Lo que hace falta para su imagen, con el prompt sin los nombres: el mismo que ya recibió FLUX.2. */
export async function prepararSinNombre(prompt: string, nombres: string[]): Promise<Preparado> {
	const guardado = guardados.get(claveDe(prompt, nombres));
	if (guardado && guardado.hasta > Date.now()) return guardado;
	const r = await cambiarNombres(prompt, nombres);
	if (r.prompt === null) error(503, { message: `No se pudo quitar el nombre del prompt (${r.falla}). Intenta de nuevo.`, motivo: 'famoso' });
	return r;
}
