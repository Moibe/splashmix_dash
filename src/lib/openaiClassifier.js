// Clasifica un prompt en varias etiquetas a la vez. La llamada a OpenAI la hace el servidor
// de esta app (src/routes/api/clasificar), que es el que tiene la clave; aquí solo se pide y se filtra.

/**
 * Categorías:
 * - text_heavy: Imagen compuesta principalmente por texto (tipografía, póster)
 * - normal: Escena u objeto general sin restricciones específicas
 * - specific_character: Menciona un personaje ficticio o real específico
 * - explicit: Contenido sexual explícito o gráfico para adultos
 */
import { postJSON } from './api'

const PERMITIDAS = new Set(['text_heavy', 'normal', 'specific_character', 'explicit'])

/**
 * Con `personajes` (bandera avisos.clasificar_personajes) el clasificador dice además el nombre de
 * cada personaje, en `characters`. Sin él se pide lo de siempre y `characters` va vacío.
 */
export async function classifyPrompt(prompt, { personajes = false } = {}) {
  if (!prompt) {
    return { labels: [], reasons: [], characters: [], ok: false }
  }
  try {
    const data = await postJSON('/clasificar', personajes ? { prompt, personajes: true } : { prompt })
    if (!data?.ok || !Array.isArray(data.labels)) {
      return { labels: [], reasons: [], characters: [], ok: false }
    }
    const labels = data.labels.filter((l) => PERMITIDAS.has(l))
    const reasons = Array.isArray(data.reasons) ? data.reasons.slice(0, 3) : []
    const characters = Array.isArray(data.characters) ? data.characters.filter((n) => typeof n === 'string' && n.trim()) : []
    return { labels, reasons, characters, ok: true }
  } catch (e) {
    return { labels: [], reasons: [], characters: [], ok: false, error: e?.message }
  }
}

export function summarizeLabels(labels) {
  if (!labels?.length) return 'sin clasificación'
  const map = {
    text_heavy: 'texto predominante',
    normal: 'imagen normal',
    specific_character: 'personaje específico',
    explicit: 'contenido explícito',
  }
  return labels.map((l) => map[l] || l).join(', ')
}
