// Google Analytics (GA4) de splashmix.ink. Tag Manager (el fragmento de app.html) pone la etiqueta de
// Google, que ya cuenta las visitas; desde aquí se le mandan los eventos de la app, directo a ella
// (send_to), así que un evento nuevo no necesita una etiqueta en Tag Manager.
//
// Dos reglas:
// - Nada personal: ni correo, ni uid, ni lo que la persona escribió.
// - Medir nunca estorba: si algo falla aquí, la app sigue igual.
//
// Donde no se carga Tag Manager (localhost y /admin) no existe dataLayer y no se manda nada.

const GA4 = 'G-V2L2EG9LPZ'

// La etiqueta de Google reconoce el comando solo si le llega el objeto `arguments`, no un arreglo.
function gtag() {
  window.dataLayer.push(arguments)
}

export function medir(evento, datos = {}) {
  if (!window.dataLayer) return
  try {
    gtag('event', evento, { ...datos, send_to: GA4 })
  } catch (err) {
    console.warn('⚠️ No se midió', evento, err)
  }
}

// --- La compra del acceso para siempre ---
// Los nombres (view_item, begin_checkout, purchase) y sus campos son los de comercio electrónico de GA4.

// `precio` es { amount, currency } en unidades de la moneda (100 MXN son 100), o null si no se supo.
function venta(precio) {
  const articulo = { item_id: 'acceso_para_siempre', item_name: 'Acceso para siempre', quantity: 1 }
  if (!precio) return { items: [articulo] }
  return { currency: precio.currency, value: precio.amount, items: [{ ...articulo, price: precio.amount }] }
}

export const medirOferta = (precio) => medir('view_item', venta(precio))
export const medirIrAPagar = (precio) => medir('begin_checkout', venta(precio))

// Stripe regresa a la persona a la misma dirección haya pagado o no, así que volver no dice nada. Al irse
// a pagar, la compra queda apuntada en el navegador, y se mide cuando su cuenta ya tiene el acceso, que
// es lo que escribe el aviso de Stripe al cobrarse el pago.
const APUNTE = 'compra_por_confirmar'
const VIGENCIA = 7 * 24 * 3600_000 // de sobra para los reintentos de Stripe, que duran tres días

export function apuntarCompra(uid, enlace, { amount, currency }) {
  try {
    // El enlace trae el identificador de la sesión de pago: con él la compra se puede buscar en Stripe.
    const [id, ambiente] = enlace.match(/cs_(live|test)_\w+/) ?? []
    if (ambiente === 'test') return // el modo de pruebas de Stripe no es una venta
    localStorage.setItem(APUNTE, JSON.stringify({ uid, id: id ?? `txn_${Date.now()}`, amount, currency, cuando: Date.now() }))
  } catch (err) {
    console.warn('⚠️ La compra no quedó apuntada para Analytics:', err)
  }
}

export function compraPorConfirmar(uid) {
  try {
    const apunte = JSON.parse(localStorage.getItem(APUNTE))
    if (!apunte) return null
    if (Date.now() - apunte.cuando < VIGENCIA) return apunte.uid === uid ? apunte : null
    localStorage.removeItem(APUNTE)
  } catch {
    // Sin almacenamiento, o con el apunte ilegible, no hay compra que medir.
  }
  return null
}

export function medirCompra(uid) {
  const apunte = compraPorConfirmar(uid)
  if (!apunte) return
  localStorage.removeItem(APUNTE) // antes de mandarla, para que no salga dos veces
  medir('purchase', { transaction_id: apunte.id, ...venta(apunte) })
}
