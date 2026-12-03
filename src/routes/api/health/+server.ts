import { json } from '@sveltejs/kit';
import { OPENAI_API_KEY, tokensHf } from '$lib/server/config';

// Estado del servidor: dice si hay clave de OpenAI y de qué cuentas hay token de HF, sin mostrarlos.
export function GET() {
	return json({ status: 'ok', openai: Boolean(OPENAI_API_KEY()), tokens_hf: Object.keys(tokensHf()).sort() });
}
