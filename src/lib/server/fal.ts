// FLUX.3 Image por fal.ai (de pago: con FLUX.3.1, unos 3 centavos de dólar por imagen de 1K y 6 por una
// de 2K). Solo lo usan las comparaciones de los administradores (/api/comparar-pro y /api/faceid-comparar).
import { error } from '@sveltejs/kit';
import { FAL_FLUX3_EDICION, FAL_FLUX3_MODELO, FAL_KEY } from './config';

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

async function pedir(modelo: string, cuerpo: Record<string, unknown>) {
	const llave = FAL_KEY();
	if (!llave) error(503, { message: 'Falta FAL_KEY en el .env del servidor', motivo: 'sin_fal' });
	const r = await fetch(`https://fal.run/${modelo}`, {
		method: 'POST',
		headers: { Authorization: `Key ${llave}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ output_format: 'jpeg', ...cuerpo }),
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

// `expandir` = que el modelo enriquezca el prompt antes (enable_prompt_expansion de fal.ai).
export function generarFlux3Pro(prompt: string, expandir: boolean) {
	return pedir(FAL_FLUX3_MODELO(), { prompt, aspect_ratio: '1:1', resolution: '1k', enable_prompt_expansion: expandir });
}

// Las proporciones que acepta fal.ai (ancho:alto).
const PROPORCIONES = ['21:9', '2:1', '16:9', '3:2', '7:5', '4:3', '5:4', '1:1', '4:5', '3:4', '5:7', '2:3', '9:16', '1:2'];

// La más parecida a ancho / alto.
export function proporcionFal(proporcion: number): string {
	const p = Number.isFinite(proporcion) && proporcion > 0 ? proporcion : 1;
	const lejos = (texto: string) => {
		const [ancho, alto] = texto.split(':').map(Number);
		return Math.abs(Math.log(ancho / alto / p));
	};
	return PROPORCIONES.reduce((mejor, otra) => (lejos(otra) < lejos(mejor) ? otra : mejor));
}

const comoDataUri = async (foto: Blob) =>
	`data:${foto.type || 'image/png'};base64,${Buffer.from(await foto.arrayBuffer()).toString('base64')}`;

// Lo que sigue al prompt cuando FLUX.3 Image recibe las fotos de Face ID: de quién es la cara y qué se
// toma de cada foto.
export const INDICACION_FLUX3_FACEID =
	'The person is the person from image 1, with exactly the same face: same face shape, eyes, eyebrows, nose, mouth, skin tone and facial marks, and the same hair unless described otherwise; the likeness must stay clearly recognizable in any art style. From image 1 take only the identity, not the clothes or the background. From image 2 take only the body pose and the framing, not the face, hair or clothes of the person in it.';
// Prueba «Face ID: dos caras»: con tres fotos (cara, segunda cara y pose).
export const INDICACION_FLUX3_DOS_CARAS =
	'There are two people in the picture. One is the person from image 1 and the other is the person from image 2, each with exactly their own face: same face shape, eyes, eyebrows, nose, mouth, skin tone and facial marks, and the same hair unless described otherwise; both likenesses must stay clearly recognizable in any art style, and the two faces must not be mixed. Unless the description says otherwise, the person from image 1 is on the left and the person from image 2 is on the right. From image 1 and image 2 take only the identities, not the clothes or the backgrounds. From image 3 take only the body poses and the framing, not the faces, hair or clothes of the people in it.';

// Comparación de Face ID: la persona de una foto en la pose de la otra, a 2K; con `cara2` (prueba «Face
// ID: dos caras»), las dos personas, y las fotos son tres. `proporcion`: la de la foto de pose. Con
// sync_mode la imagen regresa en la respuesta y no se queda en el historial de fal.ai. El precio no
// depende de cuántas fotos lleve.
export async function faceidFlux3Pro(cara: Blob, pose: Blob, prompt: string, proporcion: number, cara2: Blob | null = null) {
	const fotos = cara2 ? [cara, cara2, pose] : [cara, pose];
	const { url } = await pedir(FAL_FLUX3_EDICION(), {
		prompt: `${prompt.replace(/[.\s]+$/, '')}. ${cara2 ? INDICACION_FLUX3_DOS_CARAS : INDICACION_FLUX3_FACEID}`,
		image_urls: await Promise.all(fotos.map(comoDataUri)),
		aspect_ratio: proporcionFal(proporcion),
		resolution: '2k',
		enable_prompt_expansion: false,
		sync_mode: true
	});
	return { url };
}
