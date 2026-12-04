// Cliente de las rutas /api de esta misma app (src/routes/api). Todo lo que necesita una clave
// (OpenAI, tokens de Hugging Face) lo hace el servidor: el JS del navegador lo puede leer cualquiera,
// así que aquí no debe haber ninguna clave. Cada llamada lleva el token de sesión de Firebase.
import { auth } from './firebase'

export class ApiError extends Error {
  constructor(mensaje, status, motivo) {
    super(mensaje)
    this.name = 'ApiError'
    this.status = status
    this.motivo = motivo
  }
}

async function cabeceraAuth() {
  const user = auth.currentUser
  if (!user) throw new ApiError('Necesitas iniciar sesión', 401, 'sesion')
  return { Authorization: `Bearer ${await user.getIdToken()}` }
}

async function enviar(ruta, opciones) {
  const res = await fetch(`/api${ruta}`, opciones)
  let datos = null
  try { datos = await res.json() } catch {}
  if (!res.ok) {
    // Los errores de SvelteKit llegan como { message, motivo }.
    throw new ApiError(datos?.message || `HTTP ${res.status}`, res.status, datos?.motivo)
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

export async function postForm(ruta, formData) {
  return enviar(ruta, { method: 'POST', headers: await cabeceraAuth(), body: formData })
}

// Genera con FLUX.2 usando el token del proveedor elegido. Devuelve { url, seed }.
// Si ese proveedor se quedó sin GPU lanza ApiError con motivo 'cuota_gpu'.
export function generarImagen({ prompt, seed, randomize_seed, proveedor }) {
  return postJSON('/generar', { prompt, seed, randomize_seed, proveedor })
}
