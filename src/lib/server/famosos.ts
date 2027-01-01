// Prueba «Famosos con Face ID»: lo que hace falta para la imagen de un famoso, o de dos (si el prompt nombra a más,
// van las dos primeras personas y las demás se quitan del prompt). Las fotos, que se usan
// como caras en InstantID, las da famouset (API propia, que las saca de Wikimedia Commons con su autor y su
// licencia); y el prompt, en inglés, con sus nombres o con una descripción de cada quien en su lugar.
import { error } from '@sveltejs/kit';
import { FAMOUSET_API } from './config';
import { clasificar, MAX_PERSONAJES, quitarNombres, traducirPrompt, type NoSeUsa, type SinNombres } from './openai';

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

// `nombre` es como viene en el prompt (James Bond); `famoso.nombre`, el de la foto (Sean Connery). `alias`: todos los
// nombres del prompt que son esa persona. `papel`: los nombres del personaje de otro actor que hace en la imagen
// («Denzel Washington como Iron Man»).
type Persona = { nombre: string; alias: string[]; papel: string[]; famoso: Famoso; foto: Blob };

// `personas`: una o dos; con dos, la primera va a la izquierda de la imagen y la segunda a la derecha. `aviso`: algo
// que hay que decirle a quien la pidió.
type Preparado = { personas: Persona[]; prompt: string; aviso: string | null };

const MAX_FAMOSOS = 2; // los que caben en el InstantID de dos caras

export function validarNombres(valor: unknown): string[] {
	const nombres = Array.isArray(valor) ? valor.map((n) => (typeof n === 'string' ? n.trim() : '')) : [];
	if (!nombres.length || nombres.length > MAX_PERSONAJES || nombres.some((n) => !n || n.length > 100)) {
		error(400, { message: 'Se esperaban los nombres de los famosos del prompt', motivo: 'formato' });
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
		alias: [nombre],
		papel: [],
		famoso: { nombre: d.nombre, descripcion, personaje: d.personaje?.nombre ?? null, foto_url, autor, licencia, licencia_url, fuente_url },
		foto
	};
}

const nombresDe = ({ nombre, famoso }: Persona) => [...new Set([nombre, famoso.nombre, famoso.personaje].filter((n) => n !== null))];

// Un actor y el personaje que hace («Robert Downey Jr. como Iron Man») son dos nombres de una sola persona: queda el
// que trae a los dos. null si son dos personas (o dos personajes del mismo actor).
function juntar(a: Persona, b: Persona): Persona | null {
	const papeles = new Set([a.famoso.personaje, b.famoso.personaje].filter((p) => p !== null));
	if (a.famoso.nombre !== b.famoso.nombre || papeles.size === 2) return null;
	return { ...(b.famoso.personaje ? b : a), alias: [...a.alias, ...b.alias], papel: [...a.papel, ...b.papel] };
}

// Lo que puede ir entre dos nombres cuando el segundo es el papel o el disfraz del primero, y nada más que eso
// («Messi tan alto como Shaquille O'Neal» no lo es).
const HACE_DE = /^[\s.,"'”»]*(?:(?:vestid|disfrazad|caracterizad)[oa]s? (?:de|como)|como|en el papel de|haciendo de|interpretando a|as|dressed (?:up )?as|in the role of)(?: el| la| the)? ["'“«]*$/;
const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ');

// De quién es el papel que se nombra: «Denzel Washington como Iron Man» → { 'Denzel Washington': 'Iron Man' }. Lo que no
// venga así de claro lo decide OpenAI al quitar los nombres.
function papelesEn(prompt: string, nombres: string[]): Map<string, string> {
	const texto = plano(prompt);
	const papeles = new Map<string, string>();
	for (const quien of nombres) {
		if ([...papeles.values()].includes(quien)) continue;
		const partes = texto.split(plano(quien)).slice(1);
		const papel = nombres.find((n) => n !== quien && partes.some((p) => p.includes(plano(n)) && HACE_DE.test(p.slice(0, p.indexOf(plano(n))))));
		if (papel) papeles.set(quien, papel);
	}
	return papeles;
}

// Las dos primeras personas de `fila` (nombres, en el orden del prompt) y los nombres que ya no se tomaron.
async function primeras(fila: string[], buscar: (nombre: string) => Promise<Persona>): Promise<{ personas: Persona[]; resto: string[] }> {
	const personas: Persona[] = [];
	let resto = fila;
	while (resto.length && personas.length < MAX_FAMOSOS) {
		const tanda = resto.slice(0, MAX_FAMOSOS - personas.length);
		resto = resto.slice(tanda.length);
		for (const nueva of await Promise.all(tanda.map(buscar))) {
			const i = personas.findIndex((p) => juntar(p, nueva));
			if (i < 0) personas.push(nueva);
			else personas[i] = juntar(personas[i], nueva)!;
		}
	}
	return { personas, resto };
}

// Los que pueden poner la cara, y cómo buscar a cada uno. Sus fotos se piden una sola vez, aunque haya que volver a
// escoger. A los que solo son el papel de otro no se les exige foto: basta con saber cómo se llaman.
function reparto(prompt: string, nombres: string[]) {
	const papeles = papelesEn(prompt, nombres);
	const deOtro = new Set(papeles.values());
	const buscados = new Map<string, Promise<Persona>>();
	const buscarConPapel = async (nombre: string): Promise<Persona> => {
		const papel = papeles.get(nombre);
		if (!papel) return buscarFamoso(nombre);
		const [persona, personaje] = await Promise.all([buscarFamoso(nombre), buscarFamoso(papel).catch(() => null)]);
		return (personaje && juntar(persona, personaje)) ?? { ...persona, papel: personaje ? nombresDe(personaje) : [papel] };
	};
	const buscar = (nombre: string) => {
		const pedido = buscados.get(nombre) ?? buscarConPapel(nombre);
		buscados.set(nombre, pedido);
		return pedido;
	};
	return { fila: nombres.filter((n) => !deOtro.has(n)), buscar };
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
	const { fila, buscar } = reparto(prompt, nombres);
	// El modelo de InstantID (SDXL) entiende mucho mejor el inglés. Si no se puede, va el prompt tal cual.
	const [{ personas, resto }, ingles] = await Promise.all([primeras(fila, buscar), traducirPrompt(prompt)]);
	if (resto.length) {
		const quienes = enLista.format([...personas.map((p) => p.nombre), ...resto]);
		error(422, { message: `El prompt salió con más de dos personas (${quienes}) y aquí solo caben dos caras: no se sabría de quién es cada una.`, motivo: 'famoso' });
	}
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

// Lo que hay que decir de los que se nombran en el prompt y no ponen su cara.
function avisoDe(personas: Persona[], mencionados: Persona[], resto: string[]): string | null {
	const caras = enLista.format(personas.map((p) => p.nombre));
	const nombrados = enLista.format(mencionados.map((p) => p.nombre));
	return (
		[
			...personas.filter((p) => p.papel.length).map((p) => `Aquí ${p.papel[0]} es el papel que hace ${p.nombre}: la cara es la de ${p.nombre}.`),
			mencionados.length &&
				`Aquí a ${nombrados} solo se ${mencionados.length > 1 ? 'les' : 'le'} menciona, así que se ${personas.length > 1 ? 'usan nada más las caras' : 'usa nada más la cara'} de ${caras}.`,
			resto.length && `Van nada más las dos primeras personas, ${caras}: a ${enLista.format(resto)} se ${resto.length > 1 ? 'les' : 'le'} quitó del prompt.`
		]
			.filter(Boolean)
			.join(' ') || null
	);
}

// Las fotos de las dos primeras personas y lo que contestó OpenAI, con las dos ya en su lado de la imagen.
async function describir(prompt: string, nombres: string[]): Promise<{ personas: Persona[]; aviso: string | null; respuesta: SinNombres }> {
	const { fila: todos, buscar } = reparto(prompt, nombres);
	const mencionados: Persona[] = [];
	let fila = todos;
	for (;;) {
		const { personas, resto } = await primeras(fila, buscar);
		// De quien solo se menciona se quita el nombre si es un personaje: suele ser el disfraz de alguien. El de un
		// director («en una película de Tarantino») es el estilo que se pidió, y se queda.
		const otros = [...personas.map((p) => p.papel).filter((papel) => papel.length), ...mencionados.filter((p) => p.famoso.personaje).map(nombresDe), ...resto.map((n) => [n])];
		const respuesta = await quitarNombres(
			prompt,
			personas.map((p) => ({ nombres: nombresDe(p), foto: p.foto })),
			otros.filter(([n], i) => otros.findIndex(([m]) => m === n) === i)
		);
		// Si alguno no sale («Belinda en una película de Tarantino»), la imagen se hace con los demás.
		const ausentes = respuesta.noSeUsa === 'no_aparece' ? respuesta.ausentes.map((i) => personas[i]) : [];
		const quedan = fila.filter((n) => !ausentes.some((p) => p.alias.includes(n)));
		if (ausentes.length && quedan.length) {
			mencionados.push(...ausentes);
			fila = quedan;
			continue;
		}
		const aviso = avisoDe(personas, mencionados, resto);
		if (respuesta.prompt !== null && respuesta.izquierda === 1) personas.reverse();
		return { personas, aviso, respuesta };
	}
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
