import { json } from '@sveltejs/kit';
import { proveedores } from '$lib/proveedores';
import { FAL_KEY, OPENAI_API_KEY, tokensHf } from '$lib/server/config';
import { estadoDeLectura } from '$lib/server/freno';
import { hayLlavesReto } from '$lib/server/reto';
import { estadoServicios } from '$lib/server/serviciosPago';

// Estado del servidor: dice si hay clave de OpenAI, de qué cuentas hay token de HF, si están las
// llaves de Turnstile y si hay llave de fal.ai, sin mostrar ninguna. `cuota_hf`: si se pudo leer la cuota
// de cada cuenta en rotación ('sin_leer' = apenas se preguntó; a la siguiente visita ya se sabe).
// `servicios_pago`: cómo le fue a la última visita a los servicios que cobran y dan el acceso.
export function GET() {
	const tokens = tokensHf();
	return json({
		status: 'ok',
		openai: Boolean(OPENAI_API_KEY()),
		tokens_hf: Object.keys(tokens).sort(),
		cuota_hf: Object.fromEntries(proveedores.filter((p) => tokens[p]).map((p) => [p, estadoDeLectura(tokens[p])])),
		turnstile: hayLlavesReto(),
		fal: Boolean(FAL_KEY()),
		servicios_pago: estadoServicios()
	});
}
