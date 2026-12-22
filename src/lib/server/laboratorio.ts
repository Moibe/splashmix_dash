// Laboratorio de InstantID (solo administradores): varias «casillas», cada una un Space con el mismo
// código (Lab2 es la antigua Moibe/InstantID2-Models; las demás son duplicados) y su propio modelo base
// (variables BASE_MODEL y BASE_MODEL_VARIANT del Space). En Face ID todas generan en la misma vuelta, con las mismas fotos, prompt y semilla.
// Desde /admin se cambia el modelo de cada casilla con la API de Hugging Face: al cambiarle una
// variable, el Space se reinicia solo y baja el modelo nuevo (tarda unos minutos).
import { Client } from '@gradio/client';
import { error } from '@sveltejs/kit';
import { FACEID_LAB_SPACES, HF_LAB_TOKEN } from './config';
import { ModeloNoSirve, revisarModeloSdxl } from './sdxl';

const HF = 'https://huggingface.co';

// Etapas del Space (runtime.stage de Hugging Face) en las que se le puede pedir una imagen. Dormido
// también: la petición lo despierta, aunque esa tarde más.
const LLAMABLE = new Set(['RUNNING', 'RUNNING_BUILDING', 'RUNNING_APP_STARTING', 'SLEEPING']);
const ARRANCANDO = new Set(['BUILDING', 'APP_STARTING', 'RUNNING_BUILDING', 'RUNNING_APP_STARTING']);

export type Modelo = { modelo: string; variante: string | null };

export type Casilla = {
	casilla: number; // desde 1
	space: string;
	// null si el Space no existe (todavía no se duplica) o no se pudo consultar.
	etapa: string | null;
	existe: boolean;
	// El modelo que le pusimos en sus variables (hace falta HF_LAB_TOKEN para leerlas).
	pedido: Modelo | null;
	// El que dice el propio Space que cargó (ruta /modelo_base); null si no responde.
	cargado: Modelo | null;
	// El texto de error de Hugging Face si no arrancó (por ejemplo, el modelo no se pudo cargar).
	falla: string | null;
};

export function casillas(): string[] {
	return FACEID_LAB_SPACES();
}

export function spaceDeCasilla(casilla: unknown): string {
	const n = Number(casilla);
	const lista = casillas();
	if (!Number.isInteger(n) || n < 1) error(400, { message: 'Casilla desconocida', motivo: 'formato' });
	// Una página abierta desde antes de que se quitara la casilla la sigue pidiendo: no es una falla.
	if (n > lista.length) {
		error(410, { message: 'Suspendida: esta casilla ya no entra a las pruebas. Recarga la página y deja de salir.', motivo: 'lab' });
	}
	return lista[n - 1];
}

function cabeceras(): Record<string, string> {
	const token = HF_LAB_TOKEN();
	return token ? { Authorization: `Bearer ${token}` } : {};
}

async function conTiempo<T>(promesa: Promise<T>, ms: number): Promise<T> {
	let reloj: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promesa,
			new Promise<never>((_, rechazar) => {
				reloj = setTimeout(() => rechazar(new Error('Se acabó el tiempo de espera')), ms);
			})
		]);
	} finally {
		clearTimeout(reloj);
	}
}

export async function runtime(space: string): Promise<{ existe: boolean; etapa: string | null; falla: string | null }> {
	try {
		const r = await fetch(`${HF}/api/spaces/${space}/runtime`, { headers: cabeceras(), signal: AbortSignal.timeout(10_000) });
		if (r.status === 401 || r.status === 404) return { existe: false, etapa: null, falla: null };
		if (!r.ok) return { existe: true, etapa: null, falla: `Hugging Face respondió HTTP ${r.status}` };
		const datos = (await r.json()) as { stage?: string; errorMessage?: string };
		return { existe: true, etapa: datos.stage ?? null, falla: datos.errorMessage ? String(datos.errorMessage).slice(-600) : null };
	} catch (e) {
		return { existe: true, etapa: null, falla: (e as Error).message };
	}
}

// El modelo que el Space dice tener cargado. No usa GPU ni cola, así que responde aunque esté generando.
export async function modeloCargado(space: string): Promise<Modelo | null> {
	const token = HF_LAB_TOKEN();
	let cliente: Client | null = null;
	try {
		cliente = await conTiempo(Client.connect(space, token ? { token: token as `hf_${string}` } : {}), 20_000);
		const r = await conTiempo(cliente.predict('/modelo_base', {}), 15_000);
		const dato = (r.data as unknown[])?.[0] as { modelo?: unknown; variante?: unknown } | undefined;
		if (!dato || typeof dato.modelo !== 'string') return null;
		return { modelo: dato.modelo, variante: typeof dato.variante === 'string' ? dato.variante : null };
	} catch {
		return null;
	} finally {
		cliente?.close();
	}
}

async function variables(space: string): Promise<Modelo | null> {
	if (!HF_LAB_TOKEN()) return null;
	const r = await fetch(`${HF}/api/spaces/${space}/variables`, { headers: cabeceras(), signal: AbortSignal.timeout(10_000) });
	if (!r.ok) return null;
	const datos = (await r.json()) as Record<string, { value?: string }>;
	const modelo = datos.BASE_MODEL?.value?.trim() || '';
	return { modelo: modelo || 'wangqixun/YamerMIX_v8', variante: datos.BASE_MODEL_VARIANT?.value?.trim() || null };
}

export async function estadoCasilla(casilla: number): Promise<Casilla> {
	const space = casillas()[casilla - 1];
	const rt = await runtime(space);
	const [pedido, cargado] = await Promise.all([
		rt.existe ? variables(space).catch(() => null) : null,
		rt.existe && rt.etapa && ['RUNNING', 'RUNNING_BUILDING', 'RUNNING_APP_STARTING'].includes(rt.etapa) ? modeloCargado(space) : null
	]);
	return { casilla, space, etapa: rt.etapa, existe: rt.existe, pedido, cargado, falla: rt.etapa?.endsWith('ERROR') ? rt.falla : null };
}

export function estadoLaboratorio() {
	return Promise.all(casillas().map((_, i) => estadoCasilla(i + 1)));
}

// Si la casilla no puede generar ahora, un mensaje que diga por qué (para su recuadro en Face ID).
// También sirve para un Space de InstantID que no es casilla (`casilla` = false; el de dos caras): los
// mismos avisos, sin mandar al laboratorio de /admin, donde no sale.
export async function porQueNoGenera(space: string, casilla = true): Promise<string | null> {
	const rt = await runtime(space);
	if (!rt.existe) {
		return casilla
			? `No existe el Space ${space}: duplica otra casilla del laboratorio con ese nombre (ZeroGPU, público).`
			: `No existe el Space ${space}, o es privado.`;
	}
	if (!rt.etapa || LLAMABLE.has(rt.etapa)) return null;
	if (ARRANCANDO.has(rt.etapa)) return `${space} se está reiniciando (${rt.etapa}): espera a que termine de cargar su modelo.`;
	if (rt.etapa.endsWith('ERROR')) {
		return casilla
			? `${space} no arrancó (${rt.etapa}): revisa su modelo en /admin → Laboratorio.`
			: `${space} no arrancó (${rt.etapa}): hay que revisar sus registros en Hugging Face.`;
	}
	return `${space} está ${rt.etapa}.`;
}

async function hf(metodo: 'POST' | 'DELETE', ruta: string, cuerpo?: unknown) {
	const r = await fetch(`${HF}${ruta}`, {
		method: metodo,
		headers: { ...cabeceras(), 'Content-Type': 'application/json' },
		body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
		signal: AbortSignal.timeout(20_000)
	});
	if (r.status === 401 || r.status === 403) {
		error(502, { message: 'HF_LAB_TOKEN no tiene permiso de escritura sobre esa casilla', motivo: 'lab' });
	}
	if (!r.ok) {
		const texto = (await r.text().catch(() => '')).slice(0, 200);
		error(502, { message: `Hugging Face respondió HTTP ${r.status}: ${texto}`, motivo: 'lab' });
	}
}

function exigirToken() {
	if (!HF_LAB_TOKEN()) {
		error(503, { message: 'Falta HF_LAB_TOKEN en el .env del servidor', motivo: 'sin_token_lab' });
	}
}

// Le pone un modelo base nuevo a la casilla. Solo cambia las variables que cambian: cada cambio
// reinicia el Space. Devuelve el modelo como quedó y si hubo que reiniciar.
export async function cambiarModelo(casilla: unknown, entrada: unknown) {
	exigirToken();
	const space = spaceDeCasilla(casilla);
	if (typeof entrada !== 'string' || !entrada.trim()) error(400, { message: 'Falta el modelo', motivo: 'formato' });

	let nuevo: Modelo;
	try {
		nuevo = await revisarModeloSdxl(entrada);
	} catch (e) {
		if (e instanceof ModeloNoSirve) error(400, { message: e.message, motivo: 'modelo' });
		error(502, { message: (e as Error).message, motivo: 'lab' });
	}

	const rt = await runtime(space);
	if (!rt.existe) error(404, { message: `No existe el Space ${space}: primero duplica otra casilla del laboratorio con ese nombre.`, motivo: 'lab' });
	const antes = await variables(space);

	let cambios = 0;
	const ruta = `/api/spaces/${space}/variables`;
	// La variante primero: si el Space se reinicia entre los dos cambios, el segundo lo vuelve a reiniciar.
	if ((antes?.variante ?? null) !== nuevo.variante) {
		if (nuevo.variante) await hf('POST', ruta, { key: 'BASE_MODEL_VARIANT', value: nuevo.variante });
		else await hf('DELETE', ruta, { key: 'BASE_MODEL_VARIANT' });
		cambios++;
	}
	if (antes?.modelo !== nuevo.modelo) {
		await hf('POST', ruta, { key: 'BASE_MODEL', value: nuevo.modelo, description: 'Modelo base SDXL (lo cambia /admin de splashmix)' });
		cambios++;
	}
	return { ...nuevo, reinicia: cambios > 0 };
}

export async function reiniciar(casilla: unknown) {
	exigirToken();
	const space = spaceDeCasilla(casilla);
	await hf('POST', `/api/spaces/${space}/restart`);
}
