/**
 * Detecta estilos artísticos en un prompt. La llamada a OpenAI la hace el servidor
 * de esta app (src/routes/api/estilos), que es el que tiene la clave.
 * Devuelve { estilos: string[], ok }.
 */
import { postJSON } from './api'

export async function detectarEstilos(prompt) {
  if (!prompt || prompt.trim() === '') {
    console.warn('⚠️ Prompt vacío para detectar estilos')
    return { estilos: [], ok: false }
  }

  try {
    const data = await postJSON('/estilos', { prompt })
    if (!data?.ok) {
      return { estilos: [], ok: false }
    }
    const estilos = Array.isArray(data.estilos) ? data.estilos.filter((s) => s && s !== 'sin_estilo') : []
    console.log(`🎨 Estilos detectados (${estilos.length}):`, estilos)
    return { estilos, ok: true }
  } catch (error) {
    console.warn('⚠️ No se pudieron detectar estilos:', error?.message || error)
    return { estilos: [], ok: false }
  }
}
