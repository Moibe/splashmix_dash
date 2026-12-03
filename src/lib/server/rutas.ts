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
	error(502, { message: mensaje, motivo: 'space' });
}
