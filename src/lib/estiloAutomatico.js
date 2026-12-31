// Los estilos que agrega la app. En las imágenes de FLUX, Caravaggio: cuando el prompt no trae estilo ni pide a
// un famoso, la página sortea si va. En las de InstantID, que nunca llevan Caravaggio, los tres de abajo, por turnos.
const SUFIJO = { es: ' al estilo Caravaggio', en: ', in the style of Caravaggio' }
const MAX_PROMPT = 2000 // lo más largo que acepta el servidor (server/config.ts)

/** El prompt con el estilo automático al final, en su idioma ('es' o 'en'). null si ya no cabe. */
export function conCaravaggio(prompt, idioma) {
  const nuevo = prompt.replace(/[\s.]+$/, '') + SUFIJO[idioma]
  return nuevo.length > MAX_PROMPT ? null : nuevo
}

// Los estilos de InstantID, en el orden en que se turnan. Cómo se le pide cada uno lo sabe el servidor
// (server/imagenes.ts), que los conoce por su id.
export const ESTILOS_INSTANTID = [
  { id: 'manga', nombre: 'manga' },
  { id: 'oleo', nombre: 'óleo' },
  { id: 'anime', nombre: 'anime' }
]

const ULTIMO = 'instantidUltimoEstilo' // en localStorage: el de la última imagen que salió en este navegador
let ultimo = null // el mismo dato, por si el navegador no deja guardar

function leerUltimo() {
  try {
    return localStorage.getItem(ULTIMO) ?? ultimo
  } catch {
    return ultimo
  }
}

// Después del último va el primero, que es también con el que se empieza.
const siguienteDe = (id) => ESTILOS_INSTANTID[(ESTILOS_INSTANTID.findIndex((e) => e.id === id) + 1) % ESTILOS_INSTANTID.length]

/**
 * Qué estilo lleva lo que haga InstantID esta vez, según la bandera «InstantID: con estilo o libre»:
 * { modo, id, nombre, sigue }, donde `sigue` es el nombre del que irá después; { modo, id: null } si en el sorteo
 * le tocó salir libre, y null con 'libre', que no agrega nada.
 */
export function estiloInstantid(modo) {
  if (modo !== 'con_estilo' && modo !== 'mitad') return null
  if (modo === 'mitad' && Math.random() >= 0.5) return { modo, id: null } // 50 y 50
  const { id, nombre } = siguienteDe(leerUltimo())
  return { modo, id, nombre, sigue: siguienteDe(id).nombre }
}

/** Salió una imagen con ese estilo: la próxima lleva el siguiente. Si no salió no se llama, para no saltárselo. */
export function pasarTurno(id) {
  ultimo = id
  try {
    localStorage.setItem(ULTIMO, id)
  } catch {
    // Sin permiso para guardar, el turno dura mientras la página siga abierta.
  }
}
