// FLUX.3 Image por fal.ai (de pago, unos 3 centavos de dólar por imagen de 1K con FLUX.3.1). Solo
// lo usa la comparación de los administradores (/api/comparar-pro).
import { error } from '@sveltejs/kit';
import { FAL_FLUX3_MODELO, FAL_KEY } from './config';

const ESPERA_MS = 120_000;

type RespuestaFal = { images?: { url?: string }[]; prompt?: string; detail?: unknown };

// El texto de error de fal.ai: viene en `detail`, como texto o como lista de { msg }.
function textoDeError(datos: RespuestaFal | null, status: number): string {
	const d = datos?.detail;
	if (typeof d === 'string') return d;
	if (Array.isArray(d)) {
		const partes = d.map((x) => (x && typeof x === 'object' && 'msg' in x ? String(x.msg) : String(x)));
		if (partes.length) return partes.join('; ');
	}
	return `fal.ai respondió HTTP ${status}`;
}

// `expandir` = que el modelo enriquezca el prompt antes (enable_prompt_expansion de fal.ai).
export async function generarFlux3Pro(prompt: string, expandir: boolean) {
	const llave = FAL_KEY();
	if (!llave) error(503, { message: 'Falta FAL_KEY en el .env del servidor', motivo: 'sin_fal' });
	const modelo = FAL_FLUX3_MODELO();
	const r = await fetch(`https://fal.run/${modelo}`, {
		method: 'POST',
		headers: { Authorization: `Key ${llave}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({
			prompt,
			aspect_ratio: '1:1',
			resolution: '1k',
			enable_prompt_expansion: expandir,
			output_format: 'jpeg'
		}),
		signal: AbortSignal.timeout(ESPERA_MS)
	});
	let datos: RespuestaFal | null = null;
	try {
		datos = await r.json();
	} catch {}
	if (!r.ok) throw new Error(textoDeError(datos, r.status));
	const url = datos?.images?.[0]?.url;
	if (!url) throw new Error('fal.ai no devolvió una imagen');
	return { url, modelo, prompt: typeof datos?.prompt === 'string' ? datos.prompt : null };
}
