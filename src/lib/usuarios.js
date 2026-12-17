// /admin → «Usuarios»: los usuarios registrados (colección usuarios_ig del proyecto principal de
// Firebase), leídos desde el navegador con la sesión del administrador. Solo lectura.
// Cada documento leído cuenta como una lectura de Firestore: por eso se piden de 50 en 50.
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  setDoc,
  query,
  startAfter,
  where
} from 'firebase/firestore'
import { db } from './firebase'
import { conLimite } from './banderas'

const COLECCION = 'usuarios_ig'
export const POR_PAGINA_USUARIOS = 50
const POR_CRITERIO = 20

/** Una fecha en ms a partir de lo que traiga el campo: texto ISO (lo normal), Timestamp de Firestore o número. */
export function aMs(valor) {
  if (valor === null || valor === undefined || valor === '') return null
  if (typeof valor?.toMillis === 'function') return valor.toMillis()
  if (typeof valor === 'number') return valor < 1e12 ? valor * 1000 : valor
  const ms = Date.parse(valor)
  return Number.isNaN(ms) ? null : ms
}

const cifra = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const texto = (v) => (typeof v === 'string' && v.trim() ? v : null)

/** La compra que el aviso de Stripe dejó en su documento. Las anteriores a diciembre de 2026 no la traen. */
function aCompra(c) {
  if (!c || typeof c !== 'object') return null
  return { fecha: aMs(c.fecha), monto: cifra(c.monto), moneda: texto(c.moneda), pago: texto(c.pago), prueba: c.prueba === true }
}

function aUsuario(snap) {
  const d = snap.data()
  return {
    id: snap.id,
    // Los documentos viejos se llaman como el uid y no traen el campo.
    uid: texto(d.uid) ?? snap.id,
    nombre: texto(d.displayName),
    correo: texto(d.email),
    pais: texto(d.country_ip) ?? texto(d.country_header),
    registro: aMs(d.fecha_registro),
    ultimoUso: aMs(d.ultimo_uso),
    creditos: cifra(d.creditos),
    usos: cifra(d.usos),
    racha: cifra(d.streak),
    ritmo: cifra(d.ritmo),
    explicitos: cifra(d.explicit_counter),
    estaHora: cifra(d.esta_hora),
    // Con action_call en true la página le muestra la oferta de compra y ya no lo deja generar.
    ofertaCompra: d.action_call === true,
    // Con exento_oferta en true la página no le evalúa los umbrales (para pruebas).
    exento: d.exento_oferta === true,
    lifetime: d.lifetime === true,
    faceid: d.enabled_faceid === true,
    compra: aCompra(d.compra),
    campos: d
  }
}

/**
 * Exenta (o deja de exentar) a un usuario de la oferta de compra. Al exentarlo también se le quita
 * la marca de la oferta; al dejar de exentarlo no se le pone: la decidirán los umbrales en su
 * siguiente imagen. Solo toca esos campos de su documento. Lanza si Firestore no lo acepta.
 */
export async function fijarExencionOferta(usuario, exento) {
  const cambios = exento ? { exento_oferta: true, action_call: false, open_use: true } : { exento_oferta: false }
  await conLimite(setDoc(doc(db, COLECCION, usuario.id), cambios, { merge: true }))
  return cambios
}

/**
 * Para probar la compra sin esperar a los umbrales: le pone a un usuario la marca de la oferta y le quita el
 * acceso de por vida, que si no la taparía (así la prueba se puede repetir). Con `poner` en false solo le
 * quita la marca. Solo toca esos campos de su documento. Lanza si Firestore no lo acepta.
 */
export async function fijarOferta(usuario, poner) {
  const cambios = poner
    ? { action_call: true, open_use: false, lifetime: false }
    : { action_call: false, open_use: true }
  await conLimite(setDoc(doc(db, COLECCION, usuario.id), cambios, { merge: true }))
  return cambios
}

const masReciente = (a, b) => (b.registro ?? -Infinity) - (a.registro ?? -Infinity)

/** Cuántos documentos tiene la colección (una consulta de conteo: cuesta una lectura por cada mil). */
export async function contarUsuarios() {
  const snap = await conLimite(getCountFromServer(collection(db, COLECCION)))
  return snap.data().count
}

/**
 * Una página de usuarios, del registro más reciente al más antiguo. `despues` es el cursor que
 * devolvió la página anterior. Los documentos sin fecha_registro no salen aquí, solo al buscarlos.
 */
export async function listarUsuarios(despues = null) {
  const condiciones = [orderBy('fecha_registro', 'desc')]
  if (despues) condiciones.push(startAfter(despues))
  condiciones.push(limit(POR_PAGINA_USUARIOS))
  const snap = await conLimite(getDocs(query(collection(db, COLECCION), ...condiciones)))
  return {
    usuarios: snap.docs.map(aUsuario),
    cursor: snap.docs.at(-1) ?? null,
    hayMas: snap.docs.length === POR_PAGINA_USUARIOS
  }
}

/**
 * Busca por cómo empieza el correo o el nombre, o por el uid o el id del documento exactos.
 * Firestore no busca texto contenido, solo prefijos, y distingue mayúsculas: el correo se busca en
 * minúsculas y el nombre tal cual y con la primera letra en mayúscula.
 */
export async function buscarUsuarios(termino) {
  const t = termino.trim()
  if (!t) return []
  const col = collection(db, COLECCION)
  const empiezaCon = (campo, valor) =>
    getDocs(query(col, where(campo, '>=', valor), where(campo, '<=', valor + ''), limit(POR_CRITERIO)))
  const capital = t.charAt(0).toUpperCase() + t.slice(1)
  const consultas = [
    empiezaCon('email', t.toLowerCase()),
    empiezaCon('displayName', t),
    capital !== t ? empiezaCon('displayName', capital) : null,
    getDocs(query(col, where('uid', '==', t), limit(5))),
    // doc() lanza con un id imposible (con "/", por ejemplo): eso cuenta como "no está".
    Promise.resolve().then(() => getDoc(doc(db, COLECCION, t)))
  ].filter(Boolean)

  const resultados = await conLimite(Promise.allSettled(consultas))
  if (resultados.every((r) => r.status === 'rejected')) throw resultados[0].reason
  const porId = new Map()
  for (const r of resultados) {
    if (r.status !== 'fulfilled') continue
    const snaps = r.value.docs ?? (r.value.exists() ? [r.value] : [])
    for (const snap of snaps) porId.set(snap.id, aUsuario(snap))
  }
  return [...porId.values()].sort(masReciente)
}
