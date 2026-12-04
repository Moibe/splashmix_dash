// La recarga automática de las cuotas, para /admin. El cron de sulku_cuota recarga cada cuenta
// una vez al día y anota la hora en Firestore (power/<cuenta>.ultima_recarga).

// Entre una recarga y la siguiente pasan 24 horas; con una hora de margen, más que eso quiere
// decir que el cron se saltó a esa cuenta.
const LIMITE_MS = 25 * 60 * 60 * 1000

export function recargaAtrasada(ms, ahora = Date.now()) {
  return ahora - ms > LIMITE_MS
}

const HORA = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short' })
const DIA = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' })
const DIA_Y_ANIO = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })

const inicioDelDia = (fecha) => new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime()

// "hoy 5:00 p.m.", "ayer 5:00 p.m." o "1 dic, 5:00 p.m." (con el año si no es el de hoy).
export function cuandoFue(ms, ahora = Date.now()) {
  const fecha = new Date(ms)
  const hoy = new Date(ahora)
  const dias = Math.round((inicioDelDia(hoy) - inicioDelDia(fecha)) / 86400000)
  const hora = HORA.format(fecha)
  if (dias === 0) return `hoy ${hora}`
  if (dias === 1) return `ayer ${hora}`
  const dia = (fecha.getFullYear() === hoy.getFullYear() ? DIA : DIA_Y_ANIO).format(fecha)
  return `${dia}, ${hora}`
}
