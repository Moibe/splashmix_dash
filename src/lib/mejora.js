// Cómo se preparó el prompt de una imagen antes de crearla (banderas «Mejorar el prompt con OpenAI»,
// «Traducir el prompt al inglés», «Mejorar el prompt con FLUX.2» y «Famosos: quitar su nombre del prompt»).
// La página lo anota en la bitácora (creacion.mejora), el servidor solo acepta estos valores y /admin los
// muestra con estos nombres. De FLUX.2 solo se sabe que se le pidió: su Space no dice si lo reescribió.
export const MEJORAS = {
  no: 'No',
  openai: 'OpenAI',
  traducido: 'Traducido al inglés',
  flux2: 'FLUX.2 (pedido)',
  'openai+flux2': 'OpenAI y FLUX.2 (pedido)',
  'traducido+flux2': 'Traducido al inglés y FLUX.2 (pedido)',
  sin_nombre: 'Sin el nombre del famoso',
  'sin_nombre+flux2': 'Sin el nombre del famoso y FLUX.2 (pedido)',
  openai_fallo: 'OpenAI falló',
  traduccion_fallo: 'Traducción falló',
  'openai_fallo+flux2': 'OpenAI falló; FLUX.2 (pedido)',
  'traduccion_fallo+flux2': 'Traducción falló; FLUX.2 (pedido)'
}

// openai: lo que pasó con OpenAI antes de crear, { modo: 'mejorar' | 'traducir' | 'sin_nombre', estado }, o
// null si no se le pidió nada. estado 'ok' = se creó con su prompt; 'fallo' = no pudo y se creó con el
// original; 'igual' = se le pidió traducir y el prompt ya estaba en inglés, así que no cambió.
// 'sin_nombre' solo llega con 'ok': si no se pudo quitar, la imagen siguió el camino de siempre.
// flux2: si se le pidió a su Space que lo reescribiera.
export function comoSeMejoro(openai, flux2) {
  const partes = []
  const traducir = openai?.modo === 'traducir'
  if (openai?.modo === 'sin_nombre') partes.push('sin_nombre')
  else if (openai?.estado === 'ok') partes.push(traducir ? 'traducido' : 'openai')
  else if (openai?.estado === 'fallo') partes.push(traducir ? 'traduccion_fallo' : 'openai_fallo')
  if (flux2) partes.push('flux2')
  return partes.join('+') || 'no'
}

// Lo que llega del navegador, o null si no es uno de los valores de arriba.
export const mejoraValida = (v) => (typeof v === 'string' && Object.hasOwn(MEJORAS, v) ? v : null)

// Para /admin: el nombre de un valor guardado ('—' en las filas de antes de que se anotara).
export const nombreDeMejora = (v) => MEJORAS[v] ?? '—'

// Para /admin: cómo llamar al texto guardado en prompt_mejorado, según lo que se hizo con el prompt.
export const nombreDelTexto = (v) =>
  typeof v !== 'string' ? 'Mejorado' : v.startsWith('traducido') ? 'Traducido' : v.startsWith('sin_nombre') ? 'Sin el nombre' : 'Mejorado'
