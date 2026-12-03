// Cliente del servidor intermedio (splashmix-proxy, un Space de Hugging Face).
// Todo lo que necesita una clave (OpenAI, tokens de HF) pasa por ahí: este sitio es estático
// y cualquier visitante puede leer su JS, así que aquí no debe haber ninguna clave.
// El servidor solo atiende a usuarios con sesión: cada llamada lleva el token de Firebase.
import { auth } from './firebase'

export const PROXY_URL = (import.meta.env.VITE_PROXY_URL || 'https://moibe-splashmix-proxy.hf.space').replace(/\/+$/, '')

export class ProxyError extends Error {
  constructor(mensaje, status, motivo) {
    super(mensaje)
    this.name = 'ProxyError'
    this.status = status
    this.motivo = motivo
  }
}

async function cabeceraAuth() {
  const user = auth.currentUser
  if (!user) throw new ProxyError('Necesitas iniciar sesión', 401, 'sesion')
  return { Authorization: `Bearer ${await user.getIdToken()}` }
}

async function enviar(ruta, opciones) {
  const res = await fetch(`${PROXY_URL}${ruta}`, opciones)
  let datos = null
  try { datos = await res.json() } catch {}
  if (!res.ok) {
    const detalle = datos?.detail
    const motivo = typeof detalle === 'object' ? detalle?.motivo : undefined
    const mensaje = (typeof detalle === 'object' ? detalle?.mensaje : detalle) || `HTTP ${res.status}`
    throw new ProxyError(mensaje, res.status, motivo)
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

export async function postForm(ruta, formData) {
  return enviar(ruta, { method: 'POST', headers: await cabeceraAuth(), body: formData })
}

// Genera con FLUX.2 usando el token del proveedor elegido. Devuelve { url, seed }.
// Si ese proveedor se quedó sin GPU lanza ProxyError con motivo 'cuota_gpu'.
export function generarImagen({ prompt, seed, randomize_seed, proveedor }) {
  return postJSON('/generar', { prompt, seed, randomize_seed, proveedor })
}
