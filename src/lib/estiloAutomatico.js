// Los estilos que agrega la app. En las imágenes de FLUX, Caravaggio: cuando el prompt no trae estilo ni pide a
// un famoso, la página sortea si va. En las de InstantID, que nunca llevan Caravaggio, anime: lo dice su bandera.
const SUFIJO = { es: ' al estilo Caravaggio', en: ', in the style of Caravaggio' }
const MAX_PROMPT = 2000 // lo más largo que acepta el servidor (server/config.ts)

/** El prompt con el estilo automático al final, en su idioma ('es' o 'en'). null si ya no cabe. */
export function conCaravaggio(prompt, idioma) {
  const nuevo = prompt.replace(/[\s.]+$/, '') + SUFIJO[idioma]
  return nuevo.length > MAX_PROMPT ? null : nuevo
}

/**
 * Si lo que haga InstantID esta vez va en anime, según la bandera «InstantID: anime o libre»: { modo, va }. Con
 * 'libre' es null: no se agrega nada. Cómo se le pide el anime lo sabe el servidor (server/imagenes.ts).
 */
export function sortearAnime(modo) {
  if (modo === 'anime') return { modo, va: true }
  if (modo === 'mitad') return { modo, va: Math.random() < 0.5 } // 50 y 50
  return null
}
