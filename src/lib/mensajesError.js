// Qué se le dice a quien usa la página cuando algo falla: un caso por cada situación, con su texto en
// src/locales (errores.<caso>). El detalle técnico (código, texto del Space) no se le enseña: se queda
// en la consola y en la bitácora de errores.

/** El caso de un error de las rutas /api (ver ApiError en api.js). */
export function casoDeError(err) {
  const motivo = err?.motivo
  if (motivo === 'cuota_gpu') return 'capacidad'
  if (motivo === 'red') return 'red'
  if (motivo === 'servidor') return 'actualizando'
  if (motivo === 'espera') return 'demora'
  if (motivo === 'sesion' || err?.status === 401) return 'sesion'
  if (motivo === 'limite') return 'limite'
  if (motivo === 'prompt') return 'prompt'
  if (motivo === 'imagen') return err?.status === 413 ? 'imagenGrande' : 'imagenFalta'
  if (motivo === 'space' || motivo === 'proveedor') return 'generador'
  return 'generico'
}

/** Los casos en que volver a intentar tal cual puede funcionar. */
export const SE_PUEDE_REINTENTAR = new Set(['capacidad', 'generador', 'actualizando', 'demora', 'red', 'limite', 'generico'])
