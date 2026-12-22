// Piezas comunes de las rutas /api.
import { error } from '@sveltejs/kit';
import { proveedores } from '$lib/proveedores';
import { MAX_PROMPT, tokensHf } from './config';
import { CuentaFrenada, CuotaAgotada } from './freno';
import { mensajeDe } from './imagenes';
import { registrarUso, type Tarea } from './uso';

export function validarPrompt(prompt: unknown): string {
	if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT) {
		error(400, { message: `El prompt debe tener entre 1 y ${MAX_PROMPT} caracteres`, motivo: 'prompt' });
	}
	return prompt;
}

/**
 * Hace una llamada a un Space con la primera cuenta de Hugging Face a la que le alcance la cuota de GPU, y
 * la anota en uso_token. Empieza por `preferida`, la que sugiere la página según su contador (cualquier
 * otro texto = sin preferencia), y sigue con las demás en el orden de proveedores.js. Si la llamada falla
 * por otra cosa, no prueba con otra cuenta: fallaría igual. Si a ninguna le alcanza responde 429 'sin_gpu'.
 */
export async function conCuenta<T>(
	{ preferida, tarea, uid, nota = '' }: { preferida: unknown; tarea: Tarea; uid: string; nota?: string },
	llamada: (token: string) => Promise<T>
): Promise<{ resultado: T; proveedor: string; segundos: number }> {
	const tokens = tokensHf();
	const primera = typeof preferida === 'string' ? preferida.trim().toLowerCase() : '';
	const conToken = proveedores.filter((p) => tokens[p]);
	const orden = conToken.includes(primera) ? [primera, ...conToken.filter((p) => p !== primera)] : conToken;

	for (const proveedor of orden) {
		const inicio = Date.now();
		try {
			const resultado = await llamada(tokens[proveedor]);
			const segundos = (Date.now() - inicio) / 1000;
			console.info(`[${tarea}] ok con ${proveedor} en ${segundos.toFixed(1)}s${nota}`);
			registrarUso(proveedor, tarea, 'ok', uid, segundos);
			return { resultado, proveedor, segundos };
		} catch (e) {
			// La que se salta el freno no llegó a usarse: no va a la bitácora.
			if (e instanceof CuentaFrenada) {
				console.info(`[${tarea}] se salta ${proveedor}: ${e.message}`);
				continue;
			}
			const sinCuota = e instanceof CuotaAgotada;
			registrarUso(proveedor, tarea, sinCuota ? 'cuota' : 'error', uid, (Date.now() - inicio) / 1000);
			if (!sinCuota) errorDeSpace(e, tarea, proveedor);
			console.info(`[${tarea}] ${proveedor} sin cuota de GPU`);
		}
	}
	console.warn(`[${tarea}] a ninguna cuenta le alcanza la cuota de GPU`);
	error(429, { message: 'No hay GPU disponible en este momento. Intenta de nuevo más tarde.', motivo: 'sin_gpu' });
}

// La semilla que manda la página (la comparación de Face ID usa la misma en todos los InstantID) o,
// si no manda una válida, una al azar.
export function semillaDe(valor: unknown): number {
	const n = typeof valor === 'string' && /^\d{1,10}$/.test(valor) ? Number(valor) : NaN;
	return Number.isSafeInteger(n) && n <= 2147483647 ? n : Math.floor(Math.random() * 2147483647);
}

export async function leerJson(request: Request): Promise<Record<string, unknown>> {
	try {
		const datos = await request.json();
		if (datos && typeof datos === 'object') return datos;
	} catch {
		// cae al error de abajo
	}
	error(400, { message: 'Se esperaba un JSON', motivo: 'formato' });
}

// Convierte el fallo de un Space en la respuesta que entiende la página: 502 con qué pasó y con qué cuenta.
export function errorDeSpace(e: unknown, tarea: string, proveedor: string): never {
	const mensaje = mensajeDe(e).slice(0, 300);
	console.warn(`[${tarea}] falló con ${proveedor}: ${mensaje.slice(0, 200)}`);
	error(502, { message: mensaje, motivo: motivoDeSpace(mensaje), proveedor });
}

// Qué pasó de verdad, según el texto con que respondió el Space. Los textos vienen de su código:
// el filtro de contenido de Black Forest Labs (FLUX.2, bfl_moderation.py), los gr.Error de InstantID
// y los de ZeroGPU / Gradio. Lo que no se reconoce queda como 'space' (falla genérica del generador).
export function motivoDeSpace(mensaje: string): string {
	const m = mensaje.toLowerCase();
	if (m.includes('blocked by our content filter')) return 'filtro';
	if (m.includes('content filter is busy') || m.includes('content filter is unavailable')) return 'filtro_ocupado';
	// fal.ai (FLUX.3 Image de la comparación): su moderación habla de política de contenido / NSFW.
	if (/content (policy|moderation)|nsfw|flagged/.test(m)) return 'filtro';
	// Los dos avisos propios del InstantID de dos caras (FACEID_DUO_SPACE). Van antes que «detect a face»,
	// que el de la segunda cara también trae.
	if (m.includes('second face image')) return 'sin_cara2';
	if (m.includes('two faces can be seen')) return 'pose_sin_dos';
	if (m.includes('face in the reference image')) return 'sin_cara_pose';
	if (m.includes('detect a face') || m.includes('input face image')) return 'sin_cara';
	if (/gpu task aborted|zerogpu|cuda|out of memory|worker error|gpu.*(timeout|timed out|duration)/.test(m)) return 'gpu';
	if (/could not resolve app config|space (is )?(sleeping|paused|building)|runtime error|connection|fetch failed|econn|503|queue (is )?full|too many requests/.test(m)) return 'no_disponible';
	return 'space';
}
