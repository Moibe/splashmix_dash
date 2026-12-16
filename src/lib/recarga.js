// Las horas de las cuotas, para /admin.

// El cron de sulku_cuota recarga el contador de cada cuenta una vez al día y anota la hora en Firestore
// (power/<cuenta>.ultima_recarga).

// Entre una recarga y la siguiente pasan 24 horas; con una hora de margen, más que eso quiere
// decir que el cron se saltó a esa cuenta.
const LIMITE_MS = 25 * 60 * 60 * 1000

export function recargaAtrasada(ms, ahora = Date.now()) {
  return ahora - ms > LIMITE_MS
}

const HORA = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short' })

// Cuándo se reinicia una cuota de Hugging Face, que siempre es dentro de las 24 horas siguientes: "hoy
// 8:40 p.m." o "mañana 8:40 a.m.". null si no hay fecha o ya pasó.
export function cuandoVuelve(iso, ahora = new Date()) {
  const fecha = new Date(iso ?? NaN)
  if (!(fecha > ahora)) return null
  return `${fecha.getDate() === ahora.getDate() ? 'hoy' : 'mañana'} ${HORA.format(fecha)}`
}
