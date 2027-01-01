// Los estilos que agrega la app. En las imágenes de FLUX, Caravaggio: cuando el prompt no trae estilo ni pide a
// un famoso, la página sortea si va. En las de InstantID, que nunca llevan Caravaggio, los tres de abajo, por turnos y al azar.
const SUFIJO = { es: ' al estilo Caravaggio', en: ', in the style of Caravaggio' }
const MAX_PROMPT = 2000 // lo más largo que acepta el servidor (server/config.ts)

/** El prompt con el estilo automático al final, en su idioma ('es' o 'en'). null si ya no cabe. */
export function conCaravaggio(prompt, idioma) {
  const nuevo = prompt.replace(/[\s.]+$/, '') + SUFIJO[idioma]
  return nuevo.length > MAX_PROMPT ? null : nuevo
}

// Los estilos de InstantID. Se turnan por vueltas: salen los tres, en orden sorteado, antes de que se repita uno.
// Cómo se le pide cada uno lo sabe el servidor (server/imagenes.ts), que los conoce por su id.
export const ESTILOS_INSTANTID = [
  { id: 'manga', nombre: 'manga' },
  { id: 'oleo', nombre: 'óleo' },
  { id: 'anime', nombre: 'anime' }
]

const VUELTA = 'instantidVuelta' // en localStorage: los que ya salieron en esta vuelta («manga,anime»), en este navegador
let vuelta = '' // el mismo dato, por si el navegador no deja guardar

function yaSalieron() {
  let texto = vuelta
  try {
    texto = localStorage.getItem(VUELTA) ?? vuelta
  } catch {
    // Sin permiso para leer, vale lo que se recuerda mientras la página siga abierta.
  }
  return [...new Set(texto.split(','))].filter((id) => ESTILOS_INSTANTID.some((e) => e.id === id))
}

// Los que pueden salir ahora: los que faltan de esta vuelta. Al empezar otra, todos menos el último, para que no
// salga dos veces seguidas.
function losQueFaltan() {
  const salieron = yaSalieron()
  const faltan = ESTILOS_INSTANTID.filter((e) => !salieron.includes(e.id))
  return faltan.length ? faltan : ESTILOS_INSTANTID.filter((e) => e.id !== salieron.at(-1))
}

/**
 * Qué estilo lleva lo que haga InstantID esta vez, según la bandera «InstantID: con estilo o libre»:
 * { modo, id, nombre }, uno al azar entre los que faltan de esta vuelta; { modo, id: null } si en el sorteo le tocó
 * salir libre, y null con 'libre', que no agrega nada.
 */
export function estiloInstantid(modo) {
  if (modo !== 'con_estilo' && modo !== 'mitad') return null
  if (modo === 'mitad' && Math.random() >= 0.5) return { modo, id: null } // 50 y 50
  const faltan = losQueFaltan()
  const { id, nombre } = faltan[Math.floor(Math.random() * faltan.length)]
  return { modo, id, nombre }
}

/** Salió una imagen con ese estilo: ya no se repite en esta vuelta. Si no salió no se llama, para no gastarlo. */
export function pasarTurno(id) {
  const salieron = yaSalieron()
  // Con la vuelta completa, éste es el primero de la que sigue.
  vuelta = (salieron.length === ESTILOS_INSTANTID.length ? [id] : [...salieron.filter((otro) => otro !== id), id]).join(',')
  try {
    localStorage.setItem(VUELTA, vuelta)
  } catch {
    // Sin permiso para guardar, la vuelta dura mientras la página siga abierta.
  }
}
