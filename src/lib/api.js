// Cliente de las rutas /api de esta misma app (src/routes/api). Todo lo que necesita una clave
// (OpenAI, tokens de Hugging Face) lo hace el servidor: el JS del navegador lo puede leer cualquiera,
// así que aquí no debe haber ninguna clave. Cada llamada lleva el token de sesión de Firebase.
import { auth } from './firebase'

export class ApiError extends Error {
  constructor(mensaje, status, motivo, proveedor) {
    super(mensaje)
    this.name = 'ApiError'
    this.status = status
    this.motivo = motivo
    this.proveedor = proveedor // la cuenta de Hugging Face con la que falló, si se llegó a usar alguna
  }
}

async function cabeceraAuth() {
  const user = auth.currentUser
  if (!user) throw new ApiError('Necesitas iniciar sesión', 401, 'sesion')
  return { Authorization: `Bearer ${await user.getIdToken()}` }
}

// Un error sin cuerpo JSON no lo mandó esta app: lo contestó nginx, que está enfrente, porque la app
// no respondió (502/503: caída o reiniciándose, por ejemplo durante un deploy) o tardó más de lo que
// nginx espera (504). El código va en el texto para que la bitácora de errores siga diciendo cuál fue.
const SIN_LA_APP = {
  502: ['El servidor no respondió; puede estar reiniciándose. Intenta de nuevo en unos segundos', 'servidor'],
  503: ['El servidor no está disponible en este momento. Intenta de nuevo en unos segundos', 'servidor'],
  504: ['La respuesta tardó demasiado y el servidor dejó de esperarla. Intenta de nuevo', 'espera']
}

async function enviar(ruta, opciones) {
  let res
  try {
    res = await fetch(`/api${ruta}`, opciones)
  } catch {
    throw new ApiError('No hubo conexión con el servidor. Revisa tu internet e intenta de nuevo', 0, 'red')
  }
  let datos = null
  try { datos = await res.json() } catch {}
  if (!res.ok) {
    // Los errores de SvelteKit llegan como { message, motivo, proveedor }.
    if (datos?.message) throw new ApiError(datos.message, res.status, datos.motivo, datos.proveedor)
    const [mensaje, motivo] = SIN_LA_APP[res.status] ?? ['El servidor respondió con un error', undefined]
    throw new ApiError(`${mensaje} (HTTP ${res.status}).`, res.status, motivo)
  }
  return datos
}

export async function postJSON(ruta, cuerpo) {
  return enviar(ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await cabeceraAuth()) },
    body: JSON.stringify(cuerpo),
  })
}

export async function getJSON(ruta) {
  return enviar(ruta, { headers: await cabeceraAuth() })
}

// Para las rutas que también atienden sin sesión (/api/gratis): manda el token solo si hay sesión.
export async function getJSONPublico(ruta) {
  const user = auth.currentUser
  return enviar(ruta, { headers: user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {} })
}

export async function postForm(ruta, formData) {
  return enviar(ruta, { method: 'POST', headers: await cabeceraAuth(), body: formData })
}

// Genera con FLUX.2. `proveedor` es la cuenta de Hugging Face por la que se sugiere empezar ('' = la que
// sea). Devuelve { url, seed, proveedor }, con la cuenta que se usó.
// Si a ninguna cuenta le alcanza la cuota de GPU lanza ApiError con motivo 'sin_gpu'.
// `reescribir`: que el Space mejore el prompt antes de crear (bandera «Mejorar el prompt con FLUX.2»).
export function generarImagen({ prompt, seed, randomize_seed, proveedor, reescribir = false }) {
  return postJSON('/generar', { prompt, seed, randomize_seed, proveedor, ...(reescribir ? { reescribir: true } : {}) })
}

// El prompt que da OpenAI para crear la imagen. modo 'mejorar': reescrito con más detalle visual, en
// inglés (bandera «Mejorar el prompt con OpenAI»); modo 'traducir': el mismo prompt en inglés, sin
// agregarle nada (bandera «Traducir el prompt al inglés»).
// { ok: true, prompt } o, si no se pudo, { ok: false, error } con el motivo. Nunca lanza: sin ese
// prompt la imagen se crea con el original.
export async function mejorarPrompt(prompt, modo = 'mejorar') {
  try {
    const r = await postJSON('/mejorar', { prompt, modo })
    if (r?.ok === true && typeof r.prompt === 'string' && r.prompt.trim()) return { ok: true, prompt: r.prompt }
    return { ok: false, error: typeof r?.error === 'string' ? r.error : 'respuesta inesperada' }
  } catch (e) {
    console.warn('⚠️ No se pudo mejorar el prompt:', e?.message || e)
    return { ok: false, error: e?.message || 'no hubo respuesta' }
  }
}

// La misma imagen con FLUX.3 Image Klein, para compararla (solo administradores). modo 'tal_cual' =
// sin que su Space reescriba el prompt; 'reescrito' = con su reescritor.
// Devuelve { url, seed, prompt }, donde prompt es el que el Space usó de verdad.
export function generarImagenFlux3({ prompt, seed, randomize_seed, proveedor, modo }) {
  return postJSON('/comparar', { prompt, seed, randomize_seed, proveedor, modo })
}

// Prueba «Famosos con Face ID» (solo administradores): el mismo prompt con InstantID y la cara de los famosos de
// `nombres` (si son más de dos, las de las dos primeras personas), de la foto que da famouset. `sinNombre`: usar el prompt que dio quitarNombresFamosos, el
// que recibió FLUX.2. `escena`: la imagen de FLUX.2 de la que se toma la composición. Con dos siempre hace falta;
// con uno, sin ella, o si en ella no se ve una cara, la pose es la de la foto. `estilo`: el id de uno de
// ESTILOS_INSTANTID. Devuelve { url, proveedor, segundos, pose, famosos }, donde pose ('escena' o 'foto') es la que
// se usó y famosos, quién salió: con dos, de izquierda a derecha.
export function generarFamoso({ prompt, nombres, sinNombre = false, escena, estilo = null, proveedor }) {
  return postJSON('/famoso', { prompt, nombres, ...(sinNombre ? { sinNombre: true } : {}), ...(estilo ? { estilo } : {}), escena, proveedor })
}

// Para esa misma prueba, antes de crear: el prompt en inglés con una descripción de cada famoso, sacada de su
// foto, en lugar de su nombre; con más de dos, a los que ya no caben los quita del prompt. Devuelve
// { prompt, nombres, aviso } (los que ponen su cara y, si se nombra a alguien más, qué pasó con él); { falla } si no se pudieron quitar (se crea con los nombres), o { nota } si con ese prompt no
// se hace la imagen de los famosos. Nunca lanza.
export async function quitarNombresFamosos({ prompt, nombres }) {
  try {
    const r = await postJSON('/famoso/preparar', { prompt, nombres })
    if (typeof r?.prompt === 'string' && r.prompt.trim()) return { prompt: r.prompt, nombres: r.nombres, aviso: r.aviso }
    return { falla: typeof r?.falla === 'string' ? r.falla : 'respuesta inesperada' }
  } catch (e) {
    console.warn('⚠️ No se pudieron quitar los nombres de los famosos:', e?.message || e)
    return e?.motivo === 'famoso' ? { nota: e.message } : { falla: e?.message || 'no hubo respuesta' }
  }
}

// La tercera imagen de la comparación: FLUX.3 Image por fal.ai (de pago; solo administradores).
// Devuelve { url, modelo, prompt }.
export function generarImagenFlux3Pro({ prompt, modo }) {
  return postJSON('/comparar-pro', { prompt, modo })
}
