// El estilo automático: cuando el prompt no trae estilo, la página sortea si le agrega Caravaggio.
const SUFIJO = { es: ' al estilo Caravaggio', en: ', in the style of Caravaggio' }
const MAX_PROMPT = 2000 // lo más largo que acepta el servidor (server/config.ts)

/** El prompt con el estilo automático al final, en su idioma ('es' o 'en'). null si ya no cabe. */
export function conCaravaggio(prompt, idioma) {
  const nuevo = prompt.replace(/[\s.]+$/, '') + SUFIJO[idioma]
  return nuevo.length > MAX_PROMPT ? null : nuevo
}
