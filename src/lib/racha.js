// La racha: cuántos días seguidos lleva alguien creando imágenes. Los días son los del calendario de
// su navegador (cambian a su medianoche), no periodos de 24 horas.

/** El día del calendario local de una fecha, como número que sube de uno en uno. */
const dia = (fecha) => Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()) / 86400000

/**
 * La racha después de crear una imagen.
 * @param {unknown} racha la que llevaba
 * @param {Date | null} ultima cuándo creó la imagen anterior (null si es la primera)
 * @param {Date} ahora
 */
export function siguienteRacha(racha, ultima, ahora) {
  const actual = typeof racha === 'number' && racha >= 1 ? Math.floor(racha) : 1
  if (!ultima || Number.isNaN(ultima.getTime())) return 1
  const dias = dia(ahora) - dia(ultima)
  // El mismo día no suma. Tampoco si parece anterior: cambió de zona horaria o le movió al reloj.
  if (dias <= 0) return actual
  return dias === 1 ? actual + 1 : 1
}
