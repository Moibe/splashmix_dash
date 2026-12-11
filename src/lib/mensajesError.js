// Qué se le dice a quien usa la página cuando algo falla: un caso por cada situación, con su texto en
// src/locales (errores.<caso>). El detalle técnico (código, texto del Space) no se le enseña: se queda
// en la consola y en la bitácora de errores.

/** El caso de un error de las rutas /api (ver ApiError en api.js). */
export function casoDeError(err) {
  const motivo = err?.motivo
  // Sin cuenta: se acabaron las imágenes gratis, o algo que solo es para quien entró con Google.
  if (motivo === 'gratis_agotado') return 'gratisAgotado'
  if (motivo === 'gratis_hoy') return 'gratisHoy'
  if (motivo === 'gratis_capacidad') return 'gratisCapacidad'
  if (motivo === 'cuenta') return 'cuenta'
  // Sin cuenta, no pasó (o le falta) la verificación anti-robots.
  if (motivo === 'reto') return 'reto'
  if (motivo === 'cuota_gpu') return 'capacidad'
  if (motivo === 'red') return 'red'
  if (motivo === 'servidor') return 'actualizando'
  if (motivo === 'espera') return 'demora'
  if (motivo === 'sesion' || err?.status === 401) return 'sesion'
  if (motivo === 'limite') return 'limite'
  if (motivo === 'prompt') return 'prompt'
  if (motivo === 'imagen') return err?.status === 413 ? 'imagenGrande' : 'imagenFalta'
  // Lo que el servidor reconoció en la respuesta del generador (motivoDeSpace en rutas.ts).
  if (motivo === 'filtro') return 'filtro'
  if (motivo === 'filtro_ocupado') return 'filtroOcupado'
  if (motivo === 'sin_cara') return 'sinCara'
  if (motivo === 'sin_cara_pose') return 'sinCaraPose'
  if (motivo === 'gpu') return 'gpu'
  if (motivo === 'no_disponible') return 'noDisponible'
  if (motivo === 'space' || motivo === 'proveedor') return 'generador'
  return 'generico'
}

/** Los casos en que volver a intentar tal cual puede funcionar. */
export const SE_PUEDE_REINTENTAR = new Set(['capacidad', 'generador', 'actualizando', 'demora', 'red', 'limite', 'generico', 'filtroOcupado', 'gpu', 'noDisponible'])

/** Los casos que no son una falla sino que hace falta una cuenta: en vez del error rojo, la invitación a entrar. */
export const PIDEN_CUENTA = new Set(['gratisAgotado', 'gratisHoy', 'gratisCapacidad', 'cuenta', 'reto'])
