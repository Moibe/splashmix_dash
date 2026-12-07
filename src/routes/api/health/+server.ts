import { json } from '@sveltejs/kit';
import { OPENAI_API_KEY, tokensHf } from '$lib/server/config';
import { hayLlavesReto } from '$lib/server/reto';

// Estado del servidor: dice si hay clave de OpenAI, de qué cuentas hay token de HF y si están las
// llaves de Turnstile, sin mostrar ninguna.
export function GET() {
	return json({ status: 'ok', openai: Boolean(OPENAI_API_KEY()), tokens_hf: Object.keys(tokensHf()).sort(), turnstile: hayLlavesReto() });
}
