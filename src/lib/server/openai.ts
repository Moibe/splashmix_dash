// Las dos consultas a OpenAI que hace la app: clasificar el prompt y detectar estilos artísticos.
// Las instrucciones viven aquí y no en el navegador, así que estas rutas solo sirven para estas dos tareas.
import { OPENAI_API_KEY, OPENAI_MODEL } from './config';

const URL_OPENAI = 'https://api.openai.com/v1/responses';

const INSTRUCCIONES_CLASIFICAR = `Eres un clasificador estricto de múltiples etiquetas.
Clasifica el prompt de imagen dado en estas categorías: text_heavy, normal, specific_character, explicit.
Te explicaré cada categoría:
- text_heavy: La imagen está compuesta principalmente por texto, como tipografía o texto de póster.
- normal: La imagen representa una escena u objeto general sin restricciones específicas.
- specific_character: La imagen resultante incluiría a un personaje ficticio o real específico (o sea con nombre propio y famoso). Si menciona el estilo de por ejemplo "Van Gogh", no cuenta como un personaje, porque eso es un estilo.
Si es un tipo de personaje por ejemplo: "un sucubo" o "un vampiro" pero sin especificar alguien exacto, entonces no entra en ésta clasificación
- explicit: La imagen contiene contenido sexual explícito o gráfico para adultos.
Devuelve SOLO json con campos {"labels":[], "reasons":[]}.
Se permiten múltiples etiquetas.
No incluyas nombres de personas reales en las razones; sé genérico como "menciona una celebridad específica".`;

const INSTRUCCIONES_ESTILOS = `Eres un detector de estilos artísticos flexible y abierto.
Analiza el prompt dado y detecta CUALQUIER mención de estilos artísticos, técnicas, movimientos artísticos o referencias estilísticas.

TIPOS DE ESTILOS A DETECTAR:
- Movimientos artísticos: realista, surrealista, abstracto, minimalista, expresionista, cubismo, etc.
- Técnicas: acuarela, óleo, pastel, lápiz, digital, fotografía, etc.
- Géneros visuales: anime, comic, pixel art, cartoon, 3D, ilustración, etc.
- Épocas/Periodos: renacimiento, barroco, moderno, contemporáneo, victoriano, etc.
- Influencias de artistas: estilo Van Gogh, estilo Picasso, estilo Miyazaki, estilo Studio Ghibli, etc.
- Subcultures/Estilos: cyberpunk, steampunk, gothic, retro, vintage, neon, graffiti, etc.
- Cualquier otra referencia estilística que el usuario mencione

INSTRUCCIONES:
1. Lee el prompt cuidadosamente
2. Detecta CUALQUIER mención de estilos, técnicas, géneros, épocas o referencias estilísticas
3. NO te limites a una lista predefinida - sé flexible y abierto
4. Si hay múltiples estilos, sepáralos por comas
5. Si no detectas estilos, responde: sin_estilo
6. Devuelve SOLO el resultado en JSON: {"estilos": ["estilo1", "estilo2"] o "sin_estilo"}
7. Normaliza los nombres (ej: "estilo Van Gogh" → "Van Gogh", "tipo anime" → "anime")

EJEMPLOS:
- "pintura realista con toques expresionistas" → {"estilos": ["realista", "expresionista"]}
- "anime style pero con colores desaturados" → {"estilos": ["anime", "desaturado"]}
- "como un cuadro de Dalí en técnica digital" → {"estilos": ["Dalí", "digital"]}
- "vector art tipo retro futurista" → {"estilos": ["vector art", "retro", "futurista"]}
- "solo un gato bonito" → {"estilos": "sin_estilo"}`;

const ETIQUETAS = new Set(['text_heavy', 'normal', 'specific_character', 'explicit']);

type Json = Record<string, unknown>;

export function textoDeRespuesta(data: Json): string | null {
	if (typeof data.output_text === 'string') return data.output_text;
	for (const item of (data.output as Json[]) || []) {
		for (const parte of (item.content as Json[]) || []) {
			if ((parte.type === 'output_text' || parte.type === 'text') && typeof parte.text === 'string') {
				return parte.text;
			}
		}
	}
	return null;
}

export function jsonDeTexto(texto: string | null): Json | null {
	if (!texto) return null;
	try {
		return JSON.parse(texto);
	} catch {
		const encontrado = texto.match(/\{[\s\S]*\}/);
		if (!encontrado) return null;
		try {
			return JSON.parse(encontrado[0]);
		} catch {
			return null;
		}
	}
}

// Devuelve [json de la respuesta, error]. Nunca lanza: la app sigue generando aunque OpenAI falle.
async function consultar(instrucciones: string, prompt: string): Promise<[Json | null, string | null]> {
	const clave = OPENAI_API_KEY();
	if (!clave) return [null, 'OpenAI no configurado en el servidor'];
	let r: Response;
	try {
		r = await fetch(URL_OPENAI, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clave}` },
			body: JSON.stringify({
				model: OPENAI_MODEL(),
				// Que OpenAI no guarde la llamada en los Logs de la cuenta: los prompts ya quedan en /admin.
				store: false,
				instructions: instrucciones,
				input: [{ role: 'user', content: [{ type: 'input_text', text: `Prompt: ${prompt}\nRespond in json.` }] }],
				text: { format: { type: 'json_object' } }
			}),
			signal: AbortSignal.timeout(30_000)
		});
	} catch (e) {
		console.warn('[openai] no respondió:', (e as Error).name);
		return [null, 'OpenAI no respondió'];
	}
	if (!r.ok) {
		console.warn('[openai] HTTP', r.status);
		return [null, `OpenAI HTTP ${r.status}`];
	}
	return [jsonDeTexto(textoDeRespuesta(await r.json())), null];
}

export async function clasificar(prompt: string) {
	const [datos, err] = await consultar(INSTRUCCIONES_CLASIFICAR, prompt);
	if (err || !datos || !Array.isArray(datos.labels)) {
		return { ok: false, labels: [], reasons: [], error: err || 'Respuesta inválida' };
	}
	const labels = (datos.labels as unknown[]).filter((e): e is string => typeof e === 'string' && ETIQUETAS.has(e));
	const reasons = Array.isArray(datos.reasons) ? datos.reasons.slice(0, 3) : [];
	return { ok: true, labels, reasons };
}

export async function detectarEstilos(prompt: string) {
	const [datos, err] = await consultar(INSTRUCCIONES_ESTILOS, prompt);
	if (err || !datos) return { ok: false, estilos: [], error: err || 'Respuesta inválida' };
	const estilos = Array.isArray(datos.estilos)
		? datos.estilos.filter((e) => e && e !== 'sin_estilo').map(String)
		: [];
	return { ok: true, estilos };
}
