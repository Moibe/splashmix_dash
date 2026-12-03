import { json } from '@sveltejs/kit';
import { proveedores } from '$lib/proveedores';
import { tokensHf } from '$lib/server/config';

// Cuentas de Hugging Face que la página puede usar: las de src/lib/proveedores.js que tienen
// HF_TOKEN_<NOMBRE> en el .env, en el mismo orden. "costo" dice si hay crédito de respaldo.
// Solo nombres (ya son públicos en el JS de la página), nunca los tokens.
export function GET() {
	const tokens = tokensHf();
	return json({ proveedores: proveedores.filter((p) => tokens[p]), costo: Boolean(tokens.costo) });
}
