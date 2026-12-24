// Cómo queda anotado en la bitácora lo que dijo el clasificador de un prompt: la columna «Tipo»
// (prompt_type) y su motivo (prompt_eval). Lo usan el registro de cada imagen (firebase.js) y el
// probador de /admin, para que el probador enseñe exactamente lo que la bitácora escribiría.

// Lo que queda anotado cuando no hay clasificación: falló, no llegó a tiempo o no trajo etiquetas.
export const SIN_CLASIFICAR = 'clasificador inactivo'

// Siempre en este orden, para que el mismo conjunto de etiquetas se escriba igual y se pueda buscar.
export const ORDEN_ETIQUETAS = ['explicit', 'specific_character', 'text_heavy', 'normal']

/** `clasificacion` es lo que devuelve classifyPrompt: { ok, labels, reasons }. Devuelve { tipo, motivo }. */
export function anotacionDe(clasificacion) {
  if (!(clasificacion && clasificacion.ok && clasificacion.labels && clasificacion.labels.length > 0)) {
    return { tipo: SIN_CLASIFICAR, motivo: null }
  }
  let etiquetas = [...clasificacion.labels].sort((a, b) => ORDEN_ETIQUETAS.indexOf(a) - ORDEN_ETIQUETAS.indexOf(b))
  // "normal" acompañada de otra etiqueta no dice nada: se quita.
  if (etiquetas.length > 1) etiquetas = etiquetas.filter((etiqueta) => etiqueta !== 'normal')
  const motivo = clasificacion.reasons && clasificacion.reasons.length > 0 ? clasificacion.reasons[0] : null
  return { tipo: etiquetas.join(', '), motivo }
}

/**
 * Los personajes que nombró el clasificador, como se guardan en la bitácora (columna «Personajes»):
 * "Goku, Vegeta". null = ninguno, o no se le preguntó cuáles.
 */
export function personajesDe(clasificacion) {
  if (!(clasificacion && clasificacion.ok && Array.isArray(clasificacion.characters))) return null
  const nombres = clasificacion.characters
    .filter((nombre) => typeof nombre === 'string')
    .map((nombre) => nombre.trim())
    .filter(Boolean)
  return nombres.length > 0 ? nombres.join(', ') : null
}
