// Banderas del sitio: interruptores que viven en Firestore (colección `configuraciones` del
// proyecto principal de Firebase) y se cambian desde /admin → «Banderas».
// Cada una dice en qué documento y campo vive, qué hace y qué vale mientras nadie la fije.
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore'
import { db } from './firebase'

const COLECCION = 'configuraciones'
// Si Firestore no contesta en este tiempo, la lectura o el guardado se dan por fallidos.
const ESPERA_MS = 15000

export const GRUPOS = [
  {
    id: 'cobro',
    titulo: 'Cobro',
    nota: 'Se lee al abrir la página: el cambio aplica a quien la abra o la recargue.'
  },
  {
    id: 'oferta',
    titulo: 'Oferta de compra',
    nota: 'Los umbrales que disparan la oferta: después de cada imagen se comparan con los contadores del usuario y, con que alcance uno, queda marcado (action_call) y la página le muestra la oferta en vez de generar. Se leen en cada imagen: el cambio aplica desde la siguiente. Subir un umbral no desmarca a quien ya quedó marcado.'
  },
  {
    id: 'avisos',
    titulo: 'Avisos',
    nota: 'Los mensajes que salen arriba de la página mientras se usa. Cambian al momento, también en las páginas que ya están abiertas. Los avisos de error (pago, imagen no válida, prompt vacío…) no son banderas: salen siempre.'
  },
  {
    id: 'consola',
    titulo: 'Consola del navegador',
    nota: 'Cambian al momento, también en las páginas que ya están abiertas.'
  }
]

export const BANDERAS = [
  {
    grupo: 'cobro',
    documento: 'stripe',
    campo: 'amb_stripe',
    tipo: 'opcion',
    opciones: [
      { valor: 'prod', etiqueta: 'Producción' },
      { valor: 'dev', etiqueta: 'Pruebas', marca: 'en pruebas' }
    ],
    porOmision: 'prod',
    titulo: 'Ambiente de cobro (Stripe)',
    descripcion: 'A qué Stripe Kraken lleva el botón de comprar. En «Pruebas» nadie paga de verdad.',
    // Antes de cambiarla se pide confirmación con este texto, según la opción a la que va.
    confirmar: {
      dev: 'El botón de comprar llevará al Stripe de pruebas: nadie pagará de verdad hasta que la regreses a «Producción». Aplica a quien abra o recargue la página.',
      prod: 'El botón de comprar volverá a cobrar de verdad. Aplica a quien abra o recargue la página.'
    }
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'ritmo',
    tipo: 'numero',
    decimales: true,
    porOmision: 10,
    titulo: 'Ritmo',
    descripcion: 'Imágenes por día, en promedio desde que se registró. La oferta sale al llegar a este número.'
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'streak',
    tipo: 'numero',
    porOmision: 5,
    titulo: 'Racha',
    descripcion: 'El contador de racha del usuario (streak).'
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'explicit',
    tipo: 'numero',
    porOmision: 6,
    titulo: 'Prompts explícitos',
    descripcion: 'Cuántos prompts explícitos lleva (explicit_counter).'
  },
  {
    grupo: 'oferta',
    documento: 'oferta',
    campo: 'esta_hora',
    tipo: 'numero',
    porOmision: 10,
    titulo: 'Imágenes en una hora',
    descripcion: 'Cuántas imágenes lleva en la última hora (esta_hora).'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'idioma',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso del idioma al entrar',
    descripcion: '«🌍 Idioma: Español (MX)»: sale al iniciar sesión, cuando se elige el idioma según el país de la cuenta. Apagado, el idioma se elige igual, solo que sin aviso.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'analizando',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso «Analizando prompt…»',
    descripcion: 'Sale al pulsar «Crear imagen», mientras se revisa el prompt.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'clasificacion',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Aviso con el tipo de prompt',
    descripcion: 'Dice cómo se clasificó el prompt. Cuando la app corre local (npm run dev) sale siempre.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'estilos',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso de estilos detectados',
    descripcion: 'Dice qué estilos artísticos se encontraron en el prompt, o que no hubo.'
  },
  {
    grupo: 'avisos',
    documento: 'avisos',
    campo: 'caravaggio',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Aviso del estilo automático',
    descripcion: 'Si el prompt no trae estilo, a veces la app le agrega «al estilo Caravaggio» y lo avisa. Apagarlo solo quita el aviso: el estilo se sigue agregando.'
  },
  {
    grupo: 'consola',
    documento: 'verbose',
    campo: 'verbose-prod',
    tipo: 'si-no',
    porOmision: false,
    titulo: 'Mensajes en la consola del sitio',
    descripcion: 'Los mensajes de diagnóstico en la consola del navegador (F12) del sitio publicado. Los errores salen siempre.'
  },
  {
    grupo: 'consola',
    documento: 'verbose',
    campo: 'verbose-dev',
    tipo: 'si-no',
    porOmision: true,
    titulo: 'Mensajes en la consola en desarrollo',
    descripcion: 'Lo mismo, cuando la app corre local (npm run dev).'
  }
]

/** Si `n` sirve como valor de una bandera numérica: mayor que cero, y entero salvo que acepte decimales. */
export function numeroValido(bandera, n) {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && (bandera.decimales || Number.isInteger(n))
}

// Lo que vale una bandera según lo guardado, igual que lo interpreta la app: un sí/no ausente toma
// su valor por omisión (cualquier otro valor cuenta como sí o no), y una opción que no está en la
// lista o un número que no sirve, también.
function interpretar(bandera, guardado) {
  if (bandera.tipo === 'numero') {
    const fijada = numeroValido(bandera, guardado)
    return { valor: fijada ? guardado : bandera.porOmision, fijada }
  }
  if (bandera.tipo === 'opcion') {
    const fijada = bandera.opciones.some((o) => o.valor === guardado)
    return { valor: fijada ? guardado : bandera.porOmision, fijada }
  }
  const fijada = guardado !== undefined && guardado !== null
  return { valor: fijada ? Boolean(guardado) : bandera.porOmision, fijada }
}

const AVISOS = BANDERAS.filter((b) => b.documento === 'avisos')

/** Los avisos como están mientras nadie los cambie (o si Firestore no se puede leer). */
export const AVISOS_POR_OMISION = Object.fromEntries(AVISOS.map((b) => [b.campo, b.porOmision]))

// Si Firestore no contesta en ESPERA_MS, la promesa se da por fallida con el motivo 'sin-respuesta'.
export function conLimite(promesa) {
  let reloj
  const limite = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('sin-respuesta')), ESPERA_MS)
  })
  return Promise.race([promesa, limite]).finally(() => clearTimeout(reloj))
}

/**
 * Lee todas las banderas: cada una con su `valor` y `fijada` (si alguien ya la guardó), o con
 * `errorLectura` si su documento no se pudo leer. Lanza solo si no se pudo leer ninguno.
 */
export async function leerBanderas() {
  const documentos = [...new Set(BANDERAS.map((b) => b.documento))]
  const lecturas = await Promise.allSettled(documentos.map((d) => conLimite(getDoc(doc(db, COLECCION, d)))))
  if (lecturas.every((l) => l.status === 'rejected')) throw lecturas[0].reason
  const porDocumento = Object.fromEntries(documentos.map((d, i) => [d, lecturas[i]]))
  return BANDERAS.map((b) => {
    const lectura = porDocumento[b.documento]
    if (lectura.status === 'rejected') {
      return { ...b, valor: b.porOmision, fijada: false, errorLectura: motivoFallo(lectura.reason) }
    }
    const snap = lectura.value
    return { ...b, ...interpretar(b, snap.exists() ? snap.data()[b.campo] : undefined) }
  })
}

/** Guarda una bandera (solo su campo; el resto del documento no se toca). Lanza si Firestore no la acepta. */
export async function guardarBandera(bandera, valor) {
  await conLimite(setDoc(doc(db, COLECCION, bandera.documento), { [bandera.campo]: valor }, { merge: true }))
}

const UMBRALES = BANDERAS.filter((b) => b.documento === 'oferta')

/**
 * Los umbrales de la oferta de compra, { ritmo, streak, explicit, esta_hora }. Lo que no esté fijado
 * (o todo, si Firestore no se puede leer) vale su valor por omisión: la oferta nunca se queda sin umbrales.
 */
export async function leerUmbralesOferta() {
  let datos = {}
  try {
    const snap = await conLimite(getDoc(doc(db, COLECCION, 'oferta')))
    if (snap.exists()) datos = snap.data()
  } catch (err) {
    console.warn('No se pudieron leer los umbrales de la oferta; se usan los de omisión:', motivoFallo(err))
  }
  return Object.fromEntries(UMBRALES.map((b) => [b.campo, interpretar(b, datos[b.campo]).valor]))
}

/** Avisa cada vez que cambian los avisos en Firestore, con todos sus valores. Devuelve con qué dejar de escuchar. */
export function escucharAvisos(alCambiar) {
  return onSnapshot(
    doc(db, COLECCION, 'avisos'),
    (snap) => {
      const datos = snap.exists() ? snap.data() : {}
      alCambiar(Object.fromEntries(AVISOS.map((b) => [b.campo, interpretar(b, datos[b.campo]).valor])))
    },
    () => alCambiar({ ...AVISOS_POR_OMISION })
  )
}

/** Por qué no se pudo leer o guardar, en pocas palabras. */
export function motivoFallo(err) {
  if (err?.code === 'permission-denied') return 'Firestore no lo permitió'
  if (err?.message === 'sin-respuesta' || err?.code === 'unavailable') return 'Firestore no respondió a tiempo'
  return err?.code || err?.message || 'error desconocido'
}
