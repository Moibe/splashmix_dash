// Llamadas a los Spaces de imagen con el token de una cuenta de Hugging Face (la elige conCuenta, en
// rutas.ts). Todas pasan por el freno de los créditos prepagados (freno.ts) antes de salir.
import { error } from '@sveltejs/kit';
import { Client, handle_file } from '@gradio/client';
import { FACEID_SPACE, FLUX3_SPACE, FLUX_SPACE, PULID_SPACE } from './config';
import { apartar, CuotaAgotada, type Aparta } from './freno';

// Lo que aparta de la cuota una llamada a cada Space, según la duración que pide su código (@spaces.GPU):
// los de GPU «large» se multiplican por 1.5; los de «xlarge», por 2, y además gastan el doble por segundo.
// Si un Space cambia su código, aquí hay que cambiarlo también.
export const APARTA = {
	instantid: { segundos: 90, gasta: 1 },
	// El Space de dos caras pide 80 s (120 con el 1.5): después de la imagen redibuja cada cara aparte.
	instantidDuo: { segundos: 120, gasta: 1 },
	pulid: { segundos: 90, gasta: 1 },
	flux2: { segundos: 150, gasta: 2 },
	flux2Fotos: { segundos: 196, gasta: 2 },
	klein: { segundos: 50, gasta: 1 },
	// A 2K con dos fotos, en la proporción que más tarda.
	kleinFotos: { segundos: 191, gasta: 1 }
} satisfies Record<string, Aparta>;

const clientes = new Map<string, Promise<Client>>();

function cliente(src: string, token: string): Promise<Client> {
	const clave = `${src}\n${token}`;
	let c = clientes.get(clave);
	if (!c) {
		c = Client.connect(src, { token: token as `hf_${string}` });
		// Si la conexión falla, que el siguiente intento vuelva a probar.
		c.catch(() => clientes.delete(clave));
		clientes.set(clave, c);
	}
	return c;
}

// Hugging Face ha usado varias redacciones: "You have exceeded your free GPU quota",
// "...Pro GPU quota" y (2026-12) "You have exceeded your ZeroGPU runs limit". También "You have too many
// ZeroGPU credits allocated to running tasks".
export function esCuota(mensaje: string): boolean {
	return /gpu quota|zerogpu\b.*\b(limit|quota|credits)/i.test(mensaje);
}

export function mensajeDe(e: unknown): string {
	if (e instanceof Error) return e.message;
	if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
	return String(e);
}

async function predecir(src: string, token: string, endpoint: string, datos: unknown, aparta: Aparta) {
	const soltar = await apartar(token, aparta);
	try {
		const c = await cliente(src, token);
		return (await c.predict(endpoint, datos as Record<string, unknown>)).data as unknown[];
	} catch (e) {
		const mensaje = mensajeDe(e);
		if (esCuota(mensaje)) throw new CuotaAgotada(mensaje);
		// Por si el Space se reinició: el siguiente intento reconecta.
		clientes.delete(`${src}\n${token}`);
		throw new Error(mensaje);
	} finally {
		soltar();
	}
}

type Archivo = { url?: string; path?: string; image?: Archivo };

export function urlDeArchivo(resultado: unknown, base: string): string | null {
	if (typeof resultado === 'string') return resultado.startsWith('http') ? resultado : null;
	if (resultado && typeof resultado === 'object') {
		const r = resultado as Archivo;
		if (r.url) return r.url;
		if (r.path) return `${base}/gradio_api/file=${r.path}`;
		if (r.image) return urlDeArchivo(r.image, base);
	}
	return null;
}

// Texto a imagen con FLUX.2. Devuelve la URL pública de la imagen y la semilla usada.
// Con `reescribir`, el Space primero enriquece el prompt con su propio modelo (prompt upsampling, con
// el token del Space: no gasta cuota de la cuenta); no dice cómo quedó y, si su reescritor falla, crea
// con el prompt tal cual.
export async function generar(prompt: string, seed: number, randomizeSeed: boolean, token: string, reescribir = false) {
	const datos = await predecir(FLUX_SPACE(), token, '/infer', {
		prompt,
		input_images: [],
		seed,
		randomize_seed: randomizeSeed,
		width: 1024,
		height: 1024,
		num_inference_steps: 30,
		guidance_scale: 4,
		prompt_upsampling: reescribir
	}, APARTA.flux2);
	const url = urlDeArchivo(datos?.[0], FLUX_SPACE());
	if (!url) throw new Error('El Space no devolvió una imagen');
	return { url, seed: datos[1] };
}

// Texto a imagen con FLUX.3 Image Klein, para comparar con FLUX.2. Su Space reescribe el prompt
// (más detallado y en inglés) aunque se le pida que no: el que usó de verdad regresa en `prompt`.
// La única excepción de su código es un prompt que termina en una tabla de cajas con al menos una
// que no cubra toda la imagen. Con `tal_cual` se le agrega una: la escena en el centro (90 % del
// cuadro) descrita con el mismo texto, para que el prompt le llegue sin reescribir.
export function conCajaTalCual(prompt: string): string {
	return `${prompt} ${JSON.stringify([{ id: 'escena_1', bbox: [50, 50, 950, 950], desc: prompt }])}`;
}

export async function generarFlux3(prompt: string, seed: number, randomizeSeed: boolean, token: string, talCual = false) {
	const src = FLUX3_SPACE();
	const datos = await predecir(src, token, '/generate', {
		prompt: talCual ? conCajaTalCual(prompt) : prompt,
		input_images: [],
		mode_choice: 'Distilled (16 steps)',
		seed,
		randomize_seed: randomizeSeed,
		width: 1024,
		height: 1024,
		num_inference_steps: 16,
		guidance_scale: 1,
		prompt_upsampling: false
	}, APARTA.klein);
	const base = ((await cliente(src, token)).config?.root || '').replace(/\/+$/, '');
	const url = urlDeArchivo(datos?.[0], base);
	if (!url) throw new Error('El Space no devolvió una imagen');
	return { url, seed: datos[1], prompt: typeof datos[2] === 'string' ? datos[2] : null };
}

// Comparación de Face ID (administradores): la misma petición con PuLID para FLUX. Solo usa la foto
// de la cara; la pose no. Si su filtro NSFW la rechaza, no devuelve imagen sino un texto que lo dice.
export async function faceidPulid(cara: Blob, prompt: string, token: string) {
	const src = PULID_SPACE();
	const datos = await predecir(src, token, '/generate_image', {
		prompt,
		id_image: handle_file(cara),
		start_step: 0,
		guidance: 4,
		seed: '-1',
		true_cfg: 1,
		width: 1024,
		height: 1024,
		num_steps: 20,
		id_weight: 1,
		neg_prompt: 'bad quality, worst quality, text, signature, watermark, extra limbs',
		timestep_to_start_cfg: 1,
		max_sequence_length: 128
	}, APARTA.pulid);
	const base = ((await cliente(src, token)).config?.root || '').replace(/\/+$/, '');
	const url = urlDeArchivo(datos?.[0], base);
	if (!url) {
		const aviso = typeof datos?.[1] === 'string' ? datos[1] : '';
		throw new Error(aviso || 'El Space no devolvió una imagen');
	}
	// Tiene 4 réplicas: el navegador casi nunca daría con la que guardó la imagen.
	return { url: await comoDataUrl(url, token) };
}

// La indicación que acompaña a las dos fotos en FLUX.2: de la primera la persona, de la segunda la pose.
export const INDICACION_FLUX2_FACEID =
	'Use the face and identity of the person in image 1, in the pose of the person in image 2.';

// Comparación de Face ID (administradores): FLUX.2 con las dos fotos como imágenes de referencia.
export async function faceidFlux2(cara: Blob, pose: Blob, prompt: string, token: string) {
	const src = FLUX_SPACE();
	const datos = await predecir(src, token, '/infer', {
		prompt: `${prompt}\n\n${INDICACION_FLUX2_FACEID}`,
		input_images: [
			{ image: handle_file(cara), caption: null },
			{ image: handle_file(pose), caption: null }
		],
		seed: 0,
		randomize_seed: true,
		width: 1024,
		height: 1024,
		num_inference_steps: 30,
		guidance_scale: 4,
		prompt_upsampling: false
	}, APARTA.flux2Fotos);
	const url = urlDeArchivo(datos?.[0], src);
	if (!url) throw new Error('El Space no devolvió una imagen');
	return { url };
}

// Lo que recibe FLUX.3 Klein con las dos fotos: el prompt, qué tomar de cada una y, al final, la tabla
// de cajas sin la cual su Space lo reescribe (ver conCajaTalCual) y describe a la persona con palabras
// en vez de mandar tomar su cara.
export function promptFaceidKlein(prompt: string): string {
	const persona =
		'The person <person_1> is the person from the first image, with exactly the same face: same face shape, eyes, eyebrows, nose, mouth, skin tone and facial marks, and the same hair unless described otherwise. The likeness must stay clearly recognizable in any art style.';
	const papeles =
		'From the first image take only the identity, not the clothes or the background. From the second image take only the body pose and the framing, not the face, hair or clothes of the person in it.';
	const caja = {
		id: 'person_1',
		from: 'target',
		src_bbox: null,
		tgt_bbox: [50, 50, 950, 950],
		desc: `The person from the first image, same face and identity, in the body pose of the second image. ${prompt}`
	};
	return `${prompt.replace(/[.\s]+$/, '')}. ${persona} ${papeles} ${JSON.stringify([caja])}`;
}

// Ancho y alto con esa proporción (ancho / alto) y el área de un cuadrado de `base` px por lado, en
// múltiplos de 16.
export function medidas(proporcion: number, base = 1024): { width: number; height: number } {
	const p = Number.isFinite(proporcion) && proporcion > 0 ? Math.min(2.5, Math.max(0.4, proporcion)) : 1;
	const lado = (n: number) => Math.round(n / 16) * 16;
	return { width: lado(base * Math.sqrt(p)), height: lado(base / Math.sqrt(p)) };
}

// Comparación de Face ID (administradores): FLUX.3 Klein con las dos fotos como imágenes de referencia.
// `proporcion`: la de la foto de pose, para que la imagen salga con el mismo encuadre. Va a 2K para que
// la cara tenga más detalle: ocupa unas 3 veces la GPU de 1K (VECES_KLEIN en la página).
export async function faceidKlein(cara: Blob, pose: Blob, prompt: string, token: string, proporcion = 1) {
	const src = FLUX3_SPACE();
	const datos = await predecir(src, token, '/generate', {
		prompt: promptFaceidKlein(prompt),
		input_images: [
			{ image: handle_file(cara), caption: null },
			{ image: handle_file(pose), caption: null }
		],
		mode_choice: 'Distilled (16 steps)',
		seed: 0,
		randomize_seed: true,
		...medidas(proporcion, 2048),
		num_inference_steps: 16,
		guidance_scale: 1,
		prompt_upsampling: false
	}, APARTA.kleinFotos);
	const base = ((await cliente(src, token)).config?.root || '').replace(/\/+$/, '');
	const url = urlDeArchivo(datos?.[0], base);
	if (!url) throw new Error('El Space no devolvió una imagen');
	return { url };
}

// Los estilos que se le pueden pedir a InstantID, con lo que se pide y lo que se evita (la página los turna:
// ESTILOS_INSTANTID en estiloAutomatico.js). Manga y anime son las recetas más usadas con los modelos SDXL como el
// suyo; la de óleo está hecha como la de acuarela, que es también una de las plantillas de su Space.
const ESTILOS = {
	manga: {
		pide: (prompt: string) => `manga style ${prompt} . vibrant, high-energy, detailed, iconic, Japanese comic style`,
		evita: 'ugly, deformed, noisy, blurry, low contrast, realism, photorealistic, Western comic style'
	},
	oleo: {
		pide: (prompt: string) => `oil painting ${prompt} . visible brush strokes, rich colors, painterly, detailed, textural, artistic`,
		evita: 'anime, photorealistic, 35mm film, deformed, glitch, low contrast, noisy'
	},
	anime: {
		pide: (prompt: string) => `anime artwork ${prompt} . anime style, key visual, vibrant, studio anime, highly detailed`,
		evita: 'photo, deformed, black and white, realism, disfigured, low contrast'
	}
};
export type Estilo = keyof typeof ESTILOS;

/** El estilo que manda la página, o null (sale como diga el prompt) si no es uno de esos. */
export function estiloDe(valor: unknown): Estilo | null {
	return typeof valor === 'string' && Object.hasOwn(ESTILOS, valor) ? (valor as Estilo) : null;
}

// Imagen con la cara de una foto y la pose de otra (InstantID). Devuelve la imagen como data URL,
// porque el Space puede ser privado y sus archivos no se ven sin token.
// `src`: otro Space de InstantID con el mismo código (el de la comparación con otro modelo base).
// `cara2` (prueba «Face ID: dos caras»): la foto de una segunda persona. Solo la entiende el Space de
// dos caras (FACEID_DUO_SPACE), que la recibe como un dato más, al final: pone a la de `cara` donde está
// la cara izquierda de la foto de pose y a la de `cara2` donde está la derecha, y avisa si en la pose no
// se ven dos caras. Aparta más que los demás (APARTA.instantidDuo): después de la imagen completa redibuja
// cada cara aparte, agrandada, y la pega, así que su código pide más duración de GPU.
// Sin `pose` (prueba «Famosos con Face ID») la pose es la de la misma foto de la cara.
// `estilo` (bandera «InstantID: con estilo o libre»): uno de ESTILOS; sin él, sale como diga el prompt.
export async function faceid(
	cara: Blob,
	pose: Blob | null,
	prompt: string,
	seed: number,
	token: string,
	{ src = FACEID_SPACE(), cara2 = null, estilo = null }: { src?: string; cara2?: Blob | null; estilo?: Estilo | null } = {}
) {
	const receta = estilo && ESTILOS[estilo];
	const datos = await predecir(src, token, '/generate_image', [
		handle_file(cara),
		pose && handle_file(pose),
		receta ? receta.pide(prompt.replace(/[\s.]+$/, '')) : prompt,
		receta ? receta.evita : '', // negative_prompt
		'(No style)',
		30, // num_steps
		0.8, // identitynet_strength_ratio
		0.8, // adapter_strength_ratio
		0.4, // canny_strength
		0.4, // depth_strength
		['depth'],
		5, // guidance_scale
		seed,
		'EulerDiscreteScheduler',
		false, // enable_LCM
		true, // enhance_face_region
		...(cara2 ? [handle_file(cara2)] : []) // face2_image_path
	], cara2 ? APARTA.instantidDuo : APARTA.instantid);
	const base = ((await cliente(src, token)).config?.root || '').replace(/\/+$/, '');
	const url = urlDeArchivo(datos?.[0], base);
	if (!url) throw new Error('El Space no devolvió una imagen');
	return { url: await comoDataUrl(url, token) };
}

// Baja la imagen que dejó el Space y la devuelve como data URL, para que el navegador no tenga que
// pedírsela al Space. Hace falta cuando el Space es privado (sus archivos no se ven sin token) y
// cuando tiene varias réplicas (PuLID-FLUX tiene 4): el archivo solo está en la que generó, y cada
// petición cae en cualquiera. Las otras contestan 403 «File not allowed» (o 404), así que con esas
// se reintenta.
async function comoDataUrl(url: string, token: string): Promise<string> {
	const imagen = await bajar(url, token);
	return `data:${imagen.type};base64,${Buffer.from(await imagen.arrayBuffer()).toString('base64')}`;
}

// La imagen que hizo FLUX.2, a partir de la dirección que manda la página. Solo se baja si de verdad es un
// archivo de su Space: el servidor no debe ir a buscar cualquier dirección que le pidan.
export async function bajarDeFlux2(url: unknown): Promise<Blob> {
	const destino = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null;
	if (destino?.origin !== new URL(FLUX_SPACE()).origin || !destino.pathname.startsWith('/gradio_api/file=')) {
		error(400, { message: 'La escena no es una imagen de FLUX.2', motivo: 'imagen' });
	}
	try {
		return await bajar(destino.href);
	} catch {
		error(502, { message: 'No se pudo bajar la imagen de FLUX.2 para tomar la escena.', motivo: 'famoso' });
	}
}

async function bajar(url: string, token?: string, intentos = 12): Promise<Blob> {
	let ultimo = 0;
	for (let i = 0; i < intentos; i++) {
		const r = await fetch(url, {
			headers: token ? { Authorization: `Bearer ${token}` } : {},
			signal: AbortSignal.timeout(60_000)
		});
		if (r.ok) {
			const tipo = (r.headers.get('content-type') || 'image/png').split(';')[0];
			return new Blob([await r.arrayBuffer()], { type: tipo });
		}
		ultimo = r.status;
		await r.body?.cancel();
		if (r.status !== 403 && r.status !== 404) break;
	}
	throw new Error(`No se pudo descargar la imagen del Space: HTTP ${ultimo}`);
}
