// Cómo se mejoró el prompt de una imagen antes de crearla (banderas «Mejorar el prompt con OpenAI» y
// «Mejorar el prompt con FLUX.2»). La página lo anota en la bitácora (creacion.mejora), el servidor
// solo acepta estos valores y /admin los muestra con estos nombres.
// De FLUX.2 solo se sabe que se le pidió: su Space no dice si lo reescribió.
export const MEJORAS = {
  no: 'No',
  openai: 'OpenAI',
  flux2: 'FLUX.2 (pedido)',
  'openai+flux2': 'OpenAI y FLUX.2 (pedido)',
  openai_fallo: 'OpenAI falló',
  'openai_fallo+flux2': 'OpenAI falló; FLUX.2 (pedido)'
}

// openai: 'ok' (se creó con su prompt), 'fallo' (no pudo: se creó con el original) o null (no se le
// pidió). flux2: si se le pidió a su Space que lo reescribiera.
export function comoSeMejoro(openai, flux2) {
  const partes = []
  if (openai === 'ok') partes.push('openai')
  else if (openai === 'fallo') partes.push('openai_fallo')
  if (flux2) partes.push('flux2')
  return partes.join('+') || 'no'
}

// Lo que llega del navegador, o null si no es uno de los valores de arriba.
export const mejoraValida = (v) => (typeof v === 'string' && Object.hasOwn(MEJORAS, v) ? v : null)

// Para /admin: el nombre de un valor guardado ('—' en las filas de antes de que se anotara).
export const nombreDeMejora = (v) => MEJORAS[v] ?? '—'
