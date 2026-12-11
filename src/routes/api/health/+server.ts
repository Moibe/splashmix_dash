import { json } from '@sveltejs/kit';
import { FAL_KEY, OPENAI_API_KEY, tokensHf } from '$lib/server/config';
import { hayLlavesReto } from '$lib/server/reto';

// Estado del servidor: dice si hay clave de OpenAI, de qué cuentas hay token de HF, si están las
// llaves de Turnstile y si hay llave de fal.ai, sin mostrar ninguna.
export function GET() {
	return json({
		status: 'ok',
		openai: Boolean(OPENAI_API_KEY()),
		tokens_hf: Object.keys(tokensHf()).sort(),
		turnstile: hayLlavesReto(),
		fal: Boolean(FAL_KEY())
	});
}
