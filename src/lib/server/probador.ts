// Probador de /admin: lo que contestan HOY el clasificador del prompt y el detector de estilos, con
// las mismas funciones, las mismas instrucciones y el mismo modelo que usa la página al crear una
// imagen. No crea imágenes, no anota nada en la bitácora y no toca contadores: solo consulta a OpenAI
// y mide cuánto tardó.
import { OPENAI_API_KEY, OPENAI_MODEL } from './config';
import { clasificar, detectarEstilos, INSTRUCCIONES_CLASIFICAR, INSTRUCCIONES_CLASIFICAR_PERSONAJES, INSTRUCCIONES_ESTILOS } from './openai';

// Una petición prueba, como mucho, esta cantidad de intentos (prompts × veces), para contestar pronto.
export const MAX_INTENTOS = 10;
// Veces que se le puede preguntar lo mismo, para ver si la respuesta cambia de un intento a otro.
export const MAX_VECES = 5;
// Consultas a OpenAI que una petición hace a la vez. Cada intento son dos: clasificar y estilos.
const A_LA_VEZ = 6;

export type IntentoClasificar = { ok: boolean; labels: string[]; reasons: string[]; characters: string[]; error?: string; ms: number };
export type IntentoEstilos = { ok: boolean; estilos: string[]; error?: string; ms: number };
export type Probado = { prompt: string; clasificacion: IntentoClasificar[]; estilos: IntentoEstilos[] };

const SIN_RESPUESTA = 'respuesta inesperada';
const textos = (lista: unknown): string[] =>
	Array.isArray(lista) ? lista.filter((t): t is string => typeof t === 'string') : [];

async function intentoDeClasificar(prompt: string, personajes: boolean): Promise<IntentoClasificar> {
	const inicio = performance.now();
	try {
		const r = await clasificar(prompt, { personajes });
		const ms = Math.round(performance.now() - inicio);
		if (!r.ok) return { ok: false, labels: [], reasons: [], characters: [], error: r.error || SIN_RESPUESTA, ms };
		return { ok: true, labels: textos(r.labels), reasons: textos(r.reasons), characters: textos(r.characters), ms };
	} catch {
		return { ok: false, labels: [], reasons: [], characters: [], error: SIN_RESPUESTA, ms: Math.round(performance.now() - inicio) };
	}
}

async function intentoDeEstilos(prompt: string): Promise<IntentoEstilos> {
	const inicio = performance.now();
	try {
		const r = await detectarEstilos(prompt);
		const ms = Math.round(performance.now() - inicio);
		if (!r.ok) return { ok: false, estilos: [], error: r.error || SIN_RESPUESTA, ms };
		return { ok: true, estilos: textos(r.estilos), ms };
	} catch {
		return { ok: false, estilos: [], error: SIN_RESPUESTA, ms: Math.round(performance.now() - inicio) };
	}
}

// Corre las tareas de a `aLaVez`, en orden, y espera a todas. Ninguna tarea lanza.
async function deAPocos(tareas: (() => Promise<void>)[], aLaVez: number) {
	let siguiente = 0;
	const obrero = async () => {
		while (siguiente < tareas.length) await tareas[siguiente++]();
	};
	await Promise.all(Array.from({ length: Math.min(aLaVez, tareas.length) }, obrero));
}

// Lo que la pestaña enseña antes de probar: con qué modelo se consulta, si hay clave y las
// instrucciones tal como están hoy: las del clasificador en sus dos formas (solo etiquetas, y la que
// además dice cuáles personajes) y las del detector de estilos.
export function estadoProbador() {
	return {
		modelo: OPENAI_MODEL(),
		conClave: Boolean(OPENAI_API_KEY()),
		maxIntentos: MAX_INTENTOS,
		maxVeces: MAX_VECES,
		instrucciones: {
			clasificar: INSTRUCCIONES_CLASIFICAR,
			clasificarPersonajes: INSTRUCCIONES_CLASIFICAR_PERSONAJES,
			estilos: INSTRUCCIONES_ESTILOS
		}
	};
}

// Cada prompt, `veces` veces por el clasificador y por el detector de estilos. Con `personajes`, el
// clasificador es el que además dice cuáles personajes. Sin clave de OpenAI no consulta nada: lo dice
// con conClave: false.
export async function probar(prompts: string[], veces: number, personajes = false) {
	const modelo = OPENAI_MODEL();
	if (!OPENAI_API_KEY()) return { modelo, conClave: false, personajes, resultados: [] as Probado[] };
	const resultados: Probado[] = prompts.map((prompt) => ({ prompt, clasificacion: [], estilos: [] }));
	const tareas: (() => Promise<void>)[] = [];
	for (let vez = 0; vez < veces; vez++) {
		for (const r of resultados) {
			tareas.push(async () => {
				r.clasificacion[vez] = await intentoDeClasificar(r.prompt, personajes);
			});
			tareas.push(async () => {
				r.estilos[vez] = await intentoDeEstilos(r.prompt);
			});
		}
	}
	await deAPocos(tareas, A_LA_VEZ);
	return { modelo, conClave: true, personajes, resultados };
}
