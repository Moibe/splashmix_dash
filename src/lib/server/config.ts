// Configuración del servidor. Sale del .env del droplet (pm2 lo carga al arrancar), nunca de
// variables VITE_: esas se copian al JS del navegador.
import { env } from '$env/dynamic/private';

// Proyecto de Firebase cuyos usuarios pueden usar las rutas /api (el login con Google de la app).
export const FIREBASE_PROJECT_ID = () => env.FIREBASE_PROJECT_ID || 'splashmix-ai';

export const OPENAI_API_KEY = () => (env.OPENAI_API_KEY || '').trim();
export const OPENAI_MODEL = () => env.OPENAI_MODEL || 'gpt-4.1';

// Turnstile, la verificación anti-robots de Cloudflare para las imágenes gratis sin cuenta (reto.ts).
// La llave del sitio es pública (el servidor se la da a la página); la secreta solo vive aquí.
// Sin las dos, la verificación queda apagada.
export const TURNSTILE_SITE_KEY = () => (env.TURNSTILE_SITE_KEY || '').trim();
export const TURNSTILE_SECRET_KEY = () => (env.TURNSTILE_SECRET_KEY || '').trim();

// Spaces de imagen que usa la app.
export const FLUX_SPACE = () => env.FLUX_SPACE || 'https://black-forest-labs-flux-2-dev.hf.space';
export const FACEID_SPACE = () => env.FACEID_SPACE || 'moibe/instantid2';
// El de la comparación FLUX.2 vs FLUX.3 que ven los administradores (bandera «Comparar con FLUX.3»).
export const FLUX3_SPACE = () => env.FLUX3_SPACE || 'black-forest-labs/flux-3-image-klein';

// Comparación de Face ID que ven los administradores: PuLID para FLUX (solo usa la foto de la cara).
// FLUX.2, el otro de esa comparación, usa FLUX_SPACE con las dos fotos como referencia.
export const PULID_SPACE = () => env.PULID_SPACE || 'yanze/PuLID-FLUX';
// El mismo InstantID con otro modelo base (RealVisXL V5.0 en vez de YamerMIX): el código de las
// casillas del laboratorio con la variable BASE_MODEL del Space.
export const FACEID_REALVIS_SPACE = () => env.FACEID_REALVIS_SPACE || 'Moibe/InstantID2-RealVis';
// Prueba «Face ID: dos caras» (solo administradores): el mismo InstantID con un cambio en su código para
// poner a dos personas, cada una con su cara. Recibe un dato más que los otros, la foto de la segunda
// cara, y sin ella se porta igual que ellos.
export const FACEID_DUO_SPACE = () => env.FACEID_DUO_SPACE || 'Moibe/InstantID2-Duo';
// famouset: la API propia que da la foto de un famoso (prueba «Famosos con Face ID»).
export const FAMOUSET_API = () => (env.FAMOUSET_API || 'https://famouset-api.splashmix.ink').replace(/\/+$/, '');
// Laboratorio de InstantID (bandera «Face ID: comparar con el laboratorio»): un Space por casilla,
// separados por comas, todos con el mismo código (Lab2 es la antigua Moibe/InstantID2-Models; para una
// casilla nueva se duplica cualquiera de ellos). Todas salen en la misma vuelta, cada una con el modelo
// base que tenga su variable BASE_MODEL, y ese modelo se cambia desde /admin.
export const FACEID_LAB_SPACES = () =>
	(env.FACEID_LAB_SPACES || [1, 2, 3, 4, 5].map((n) => `Moibe/InstantID2-Lab${n}`).join(','))
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
// Token de Hugging Face con permiso de escritura solo sobre esas casillas: con él, /admin les cambia
// las variables. Ojo con el nombre: no empieza con HF_TOKEN_ porque esas son las cuentas de la rotación.
export const HF_LAB_TOKEN = () => (env.HF_LAB_TOKEN || '').trim();

// fal.ai, para la tercera imagen de esa comparación: FLUX.3 Image, que no tiene pesos abiertos y solo
// se usa por API de pago. Sin FAL_KEY, su recuadro dice que falta la llave y lo demás sigue igual.
export const FAL_KEY = () => (env.FAL_KEY || '').trim();
export const FAL_FLUX3_MODELO = () => env.FAL_FLUX3_MODELO || 'fal-ai/flux-3.1-image';
// El mismo, con fotos de referencia: para la comparación de Face ID.
export const FAL_FLUX3_EDICION = () => env.FAL_FLUX3_EDICION || 'fal-ai/flux-3.1-image/edit';

// Solicitudes por minuto que puede hacer un mismo usuario, sumando todas las rutas.
// Una generación usa unas 6 (clasificar, estilos, generar, registrar, calificación, action)
// más los reintentos por cuota.
export const LIMITE_POR_MINUTO = () => Number(env.LIMITE_POR_MINUTO) || 60;

// Correos (de la cuenta de Google con la que se entra a la app) que pueden ver /admin, separados
// por comas. Sin esta variable nadie es administrador.
export const ADMIN_EMAILS = () =>
	(env.ADMIN_EMAILS || '')
		.split(',')
		.map((c) => c.trim().toLowerCase())
		.filter(Boolean);

export const MAX_PROMPT = 2000;
export const MAX_IMAGEN_BYTES = 10 * 1024 * 1024;

// Cada proveedor es una cuenta de Hugging Face con su cuota de GPU: una variable HF_TOKEN_<NOMBRE>
// por cuenta (HF_TOKEN_MOIBE, HF_TOKEN_IRINA, ...). Los nombres coinciden con src/lib/proveedores.js.
const PREFIJO_TOKEN = 'HF_TOKEN_';
// Un token de Hugging Face es "hf_" + letras y números (37 caracteres). Cualquier otro valor, como el
// "hf_..." de .env.example, cuenta como vacío: si contara, la página rotaría hacia esa cuenta y
// Hugging Face trataría la llamada como anónima (la cuota de la IP del servidor, compartida por todos).
const FORMA_TOKEN = /^hf_[A-Za-z0-9]{30,}$/;

export function tokensHf(): Record<string, string> {
	const tokens: Record<string, string> = {};
	for (const [nombre, valor] of Object.entries(env)) {
		const token = valor?.trim() ?? '';
		if (nombre.toUpperCase().startsWith(PREFIJO_TOKEN) && FORMA_TOKEN.test(token)) {
			tokens[nombre.slice(PREFIJO_TOKEN.length).toLowerCase()] = token;
		}
	}
	return tokens;
}
