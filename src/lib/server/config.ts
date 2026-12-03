// Configuración del servidor. Sale del .env del droplet (pm2 lo carga al arrancar), nunca de
// variables VITE_: esas se copian al JS del navegador.
import { env } from '$env/dynamic/private';

// Proyecto de Firebase cuyos usuarios pueden usar las rutas /api (el login con Google de la app).
export const FIREBASE_PROJECT_ID = () => env.FIREBASE_PROJECT_ID || 'splashmix-ai';

export const OPENAI_API_KEY = () => (env.OPENAI_API_KEY || '').trim();
export const OPENAI_MODEL = () => env.OPENAI_MODEL || 'gpt-4.1';

// Spaces de imagen que usa la app.
export const FLUX_SPACE = () => env.FLUX_SPACE || 'https://black-forest-labs-flux-2-dev.hf.space';
export const FACEID_SPACE = () => env.FACEID_SPACE || 'moibe/instantid2';

// Solicitudes por minuto que puede hacer un mismo usuario, sumando todas las rutas.
// Una generación usa unas 6 (clasificar, estilos, generar, registrar, calificación, action)
// más los reintentos por cuota.
export const LIMITE_POR_MINUTO = () => Number(env.LIMITE_POR_MINUTO) || 60;

export const MAX_PROMPT = 2000;
export const MAX_IMAGEN_BYTES = 10 * 1024 * 1024;

// Cada proveedor es una cuenta de Hugging Face con su cuota de GPU: una variable HF_TOKEN_<NOMBRE>
// por cuenta (HF_TOKEN_MOIBE, ..., HF_TOKEN_COSTO). Los nombres coinciden con src/lib/proveedores.js.
const PREFIJO_TOKEN = 'HF_TOKEN_';

export function tokensHf(): Record<string, string> {
	const tokens: Record<string, string> = {};
	for (const [nombre, valor] of Object.entries(env)) {
		if (nombre.toUpperCase().startsWith(PREFIJO_TOKEN) && valor?.trim()) {
			tokens[nombre.slice(PREFIJO_TOKEN.length).toLowerCase()] = valor.trim();
		}
	}
	return tokens;
}
