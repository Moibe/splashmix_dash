// Piezas comunes de las rutas /api.
import { error } from '@sveltejs/kit';
import { MAX_PROMPT, tokensHf } from './config';
import { CuotaAgotada, mensajeDe } from './imagenes';

export function validarPrompt(prompt: unknown): string {
	if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT) {
		error(400, { message: `El prompt debe tener entre 1 y ${MAX_PROMPT} caracteres`, motivo: 'prompt' });
	}
	return prompt;
}

// Token de Hugging Face del proveedor que eligió la página (la página lleva la cuenta de cuotas en Firestore).
export function tokenDe(proveedor: unknown): string {
	const nombre = typeof proveedor === 'string' ? proveedor.trim().toLowerCase() : '';
	const token = nombre && nombre.length <= 40 ? tokensHf()[nombre] : undefined;
	if (!token && nombre === 'costo') {
		// La página pide "costo" cuando ya no le queda cuota a ninguna cuenta. Sin HF_TOKEN_COSTO no hay
		// respaldo: para quien usa la app eso es "sin GPU por ahora", no un error de configuración.
		console.warn('[api] todas las cuentas sin cuota y no hay HF_TOKEN_COSTO');
		error(429, { message: 'No hay GPU disponible en este momento. Intenta de nuevo más tarde.', motivo: 'cuota_gpu' });
	}
	if (!token) {
		error(400, { message: `Proveedor sin token configurado: ${String(proveedor).slice(0, 40)}`, motivo: 'proveedor' });
	}
	return token;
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

// Convierte el fallo de un Space en la respuesta que entiende la página:
// 429 'cuota_gpu' para rotar de proveedor, 502 'space' para cualquier otra cosa.
export function errorDeSpace(e: unknown, tarea: string, proveedor: unknown): never {
	const mensaje = mensajeDe(e).slice(0, 300);
	if (e instanceof CuotaAgotada) {
		console.info(`[${tarea}] ${proveedor} sin cuota de GPU`);
		error(429, { message: mensaje, motivo: 'cuota_gpu' });
	}
	console.warn(`[${tarea}] falló con ${proveedor}: ${mensaje.slice(0, 200)}`);
	error(502, { message: mensaje, motivo: motivoDeSpace(mensaje) });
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
	if (m.includes('face in the reference image')) return 'sin_cara_pose';
	if (m.includes('detect a face') || m.includes('input face image')) return 'sin_cara';
	if (/gpu task aborted|zerogpu|cuda|out of memory|worker error|gpu.*(timeout|timed out|duration)/.test(m)) return 'gpu';
	if (/could not resolve app config|space (is )?(sleeping|paused|building)|runtime error|connection|fetch failed|econn|503|queue (is )?full|too many requests/.test(m)) return 'no_disponible';
	return 'space';
}
