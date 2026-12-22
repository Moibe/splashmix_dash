// El «estudio» de ventas, del lado del navegador. Dos cosas:
//  - en la página: la foto de cada momento del embudo de compra (se le mostró la oferta, clic en
//    comprar, cancelar), con las banderas, los contadores del usuario y el contexto;
//  - en /admin → «Estudio»: juntar lo del servidor con los documentos de Firestore y armar los CSV.
import { getDoc } from 'firebase/firestore'
import { getJSON, postJSON } from './api'
import { getUserDocRefByUid } from './firebase'
import { BANDERAS, leerAmbienteCobro, leerBanderas, leerUmbralesOferta } from './banderas'
import { aMs, listarUsuarios } from './usuarios'

const K_LLEGADA = 'splashmix_llegada'

/**
 * La primera vez que alguien abre el sitio en este navegador: de dónde venía. Se guarda una sola vez,
 * para que la foto de una compra diga cómo llegó esa persona aunque compre días después.
 */
export function anotarLlegada() {
  try {
    if (localStorage.getItem(K_LLEGADA)) return
    const q = new URLSearchParams(location.search)
    let desde = ''
    try {
      desde = document.referrer ? new URL(document.referrer).hostname : ''
    } catch {
      desde = ''
    }
    const llegada = { fecha: new Date().toISOString(), desde: desde === location.hostname ? '' : desde }
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const v = q.get(k)
      if (v) llegada[k] = v.slice(0, 80)
    }
    localStorage.setItem(K_LLEGADA, JSON.stringify(llegada))
  } catch {
    // Sin almacenamiento (modo privado estricto): la foto sale sin este dato.
  }
}

function llegada() {
  try {
    return JSON.parse(localStorage.getItem(K_LLEGADA) || 'null')
  } catch {
    return null
  }
}

// Del documento del usuario, lo que sirve para el estudio. Sin nombre ni correo.
const CAMPOS_USUARIO = ['creditos', 'usos', 'ritmo', 'streak', 'explicit_counter', 'esta_hora', 'personaje_counter', 'country_ip', 'country_header', 'fecha_registro', 'ultimo_uso', 'action_call', 'lifetime', 'open_use', 'exento_oferta', 'enabled_faceid']

function delUsuario(d) {
  const salida = {}
  for (const c of CAMPOS_USUARIO) {
    const v = d?.[c]
    if (v === undefined || v === null) continue
    salida[c] = typeof v === 'object' ? (aMs(v) ? new Date(aMs(v)).toISOString() : null) : v
  }
  return salida
}

/**
 * Guarda un momento del embudo de compra con su foto. Nunca estorba: si algo falla, solo lo dice en
 * la consola. `avisos` son las banderas que la página ya tiene; `extra`, lo propio del momento
 * (precio mostrado, qué pestaña, etc.).
 */
export async function anotarMomento(tipo, { uid, avisos = {}, idioma = '', extra = {} }) {
  try {
    const [umbrales, ambiente, ref] = await Promise.all([leerUmbralesOferta(), leerAmbienteCobro().catch(() => null), getUserDocRefByUid(uid)])
    const snap = ref ? await getDoc(ref) : null
    const usuario = snap?.exists() ? snap.data() : {}
    const banderas = {}
    for (const [k, v] of Object.entries(avisos)) banderas[`avisos.${k}`] = v
    for (const [k, v] of Object.entries(umbrales)) banderas[`oferta.${k}`] = v
    if (ambiente) banderas['stripe.amb_stripe'] = ambiente
    const registro = aMs(usuario.fecha_registro)
    await postJSON('/momento', {
      tipo,
      datos: {
        usuario: delUsuario(usuario),
        dias_desde_registro: registro ? Math.round(((Date.now() - registro) / 86400000) * 10) / 10 : null,
        banderas,
        contexto: {
          idioma,
          idioma_navegador: navigator.language || '',
          celular: matchMedia('(max-width: 768px)').matches,
          ancho: innerWidth,
          alto: innerHeight,
          zona: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
          hora_local: new Date().getHours(),
          dia_semana: new Date().getDay(),
          llegada: llegada()
        },
        ...extra
      }
    })
  } catch (err) {
    console.warn('No se anotó el momento', tipo, err?.message)
  }
}

// ---------------------------------------------------------------------------------------------
// /admin → «Estudio»

/** Le dice al servidor cuánto valen ahora las banderas de Firestore, para su historial. */
export async function anotarBanderasEnHistorial(lista) {
  const banderas = {}
  for (const b of lista) {
    if (b.origen === 'servidor' || b.errorLectura || b.tipo === 'accion') continue
    banderas[`${b.documento}.${b.campo}`] = b.valor
  }
  if (Object.keys(banderas).length === 0) return
  try {
    await postJSON('/admin/estudio', { banderas })
  } catch (err) {
    console.warn('No se anotó el historial de banderas:', err?.message)
  }
}

const CLAVES_BANDERAS = BANDERAS.filter((b) => b.tipo !== 'accion').map((b) => (b.origen === 'servidor' ? `servidor.${b.campo}` : `${b.documento}.${b.campo}`))

// Lo que valía cada bandera en una fecha, según el historial (del más antiguo al más reciente).
function banderasEn(historial, ms) {
  const valores = {}
  for (const c of historial) {
    if (Date.parse(c.fecha) > ms) break
    valores[c.clave] = c.valor
  }
  return valores
}

const fechaIso = (ms) => (ms ? new Date(ms).toISOString() : '')
const dias = (a, b) => (a && b ? Math.round(((b - a) / 86400000) * 10) / 10 : '')

function resultadoDe(u, p) {
  if (u?.lifetime) return 'compro'
  if (p.clics_en_comprar > 0) return 'clic_en_comprar_sin_pagar'
  if (u?.ofertaCompra || p.oferta_primera_vez || p.veces_que_vio_la_oferta > 0) return 'vio_la_oferta_sin_clic'
  if (u) return 'con_cuenta_sin_oferta'
  return 'sin_cuenta'
}

/**
 * Junta todo: los usuarios de Firestore (todos, de 50 en 50), lo que el servidor tiene de cada uid,
 * los momentos del embudo y el historial de banderas. `avance(n)` avisa cuántos usuarios lleva.
 * Devuelve { personas, momentos, banderas, cuenta } con filas planas, listas para CSV.
 */
export async function armarEstudio(avance = () => {}) {
  // Antes de leer, el historial se pone al día con lo que valen hoy las banderas.
  await anotarBanderasEnHistorial(await leerBanderas())
  const servidor = await getJSON('/admin/estudio')

  const usuarios = []
  let cursor = null
  for (;;) {
    const pagina = await listarUsuarios(cursor)
    usuarios.push(...pagina.usuarios)
    avance(usuarios.length)
    if (!pagina.hayMas || !pagina.cursor) break
    cursor = pagina.cursor
  }
  const porUid = new Map(usuarios.map((u) => [u.uid, u]))
  const uids = new Set([...porUid.keys(), ...Object.keys(servidor.personas)])

  // El último momento de cada tipo, por persona.
  const ultimo = {}
  for (const m of servidor.momentos) (ultimo[m.uid] ??= {})[m.tipo] = m

  const personas = []
  for (const uid of uids) {
    const u = porUid.get(uid) ?? null
    const p = servidor.personas[uid] ?? {}
    const resultado = resultadoDe(u, p)
    const compra = u?.compra ?? null
    const m = ultimo[uid] ?? {}
    // La foto que mejor explica su resultado: el clic con que compró, o la última oferta que vio.
    const foto = m.click_buy ?? m.oferta ?? m.cancel_buy ?? null
    // Sin foto, las banderas salen del historial: las de su compra o las de su último uso.
    const cuando = compra?.fecha ?? (foto ? Date.parse(foto.fecha) : null) ?? u?.ultimoUso ?? (p.ultima_imagen ? Date.parse(p.ultima_imagen) : null)
    const banderas = foto?.datos?.banderas ?? (cuando ? banderasEn(servidor.banderas, cuando) : {})
    const contexto = foto?.datos?.contexto ?? {}
    const fila = {
      uid,
      resultado,
      tiene_cuenta: u ? 1 : 0,
      pais: u?.pais ?? '',
      fecha_registro: fechaIso(u?.registro),
      ultimo_uso: fechaIso(u?.ultimoUso),
      dias_registro_a_ultimo_uso: dias(u?.registro, u?.ultimoUso),
      creditos: u?.creditos ?? '',
      usos: u?.usos ?? '',
      ritmo: u?.ritmo ?? '',
      racha: u?.racha ?? '',
      explicitos: u?.explicitos ?? '',
      en_una_hora: u?.estaHora ?? '',
      exento_de_oferta: u?.exento ? 1 : 0,
      faceid_habilitado: u?.faceid ? 1 : 0,
      compra_fecha: fechaIso(compra?.fecha),
      compra_monto: compra?.monto ?? '',
      compra_moneda: compra?.moneda ?? '',
      compra_de_prueba: compra ? (compra.prueba ? 1 : 0) : '',
      dias_registro_a_compra: dias(u?.registro, compra?.fecha),
      ...Object.fromEntries(COLUMNAS_SERVIDOR.map((c) => [c, p[c] ?? ''])),
      dias_primera_oferta_a_compra: dias(p.oferta_primera_vez ? Date.parse(p.oferta_primera_vez) : null, compra?.fecha),
      foto_de: foto ? foto.tipo : cuando ? 'historial' : '',
      foto_fecha: foto?.fecha ?? fechaIso(cuando),
      precio_mostrado: foto?.datos?.precio?.monto ?? '',
      moneda_mostrada: foto?.datos?.precio?.moneda ?? '',
      idioma: contexto.idioma ?? '',
      celular: contexto.celular === undefined ? '' : contexto.celular ? 1 : 0,
      zona_horaria: contexto.zona ?? '',
      llego_desde: contexto.llegada?.desde ?? '',
      utm_source: contexto.llegada?.utm_source ?? '',
      utm_campaign: contexto.llegada?.utm_campaign ?? '',
      ...Object.fromEntries(CLAVES_BANDERAS.map((c) => [`bandera_${c}`, banderas[c] ?? '']))
    }
    personas.push(fila)
  }
  // Primero quienes compraron; luego por lo lejos que llegaron.
  const ORDEN = ['compro', 'clic_en_comprar_sin_pagar', 'vio_la_oferta_sin_clic', 'con_cuenta_sin_oferta', 'sin_cuenta']
  personas.sort((a, b) => ORDEN.indexOf(a.resultado) - ORDEN.indexOf(b.resultado) || (a.fecha_registro < b.fecha_registro ? 1 : -1))

  const momentos = servidor.momentos.map((m) => ({
    uid: m.uid,
    tipo: m.tipo,
    fecha: m.fecha,
    dias_desde_registro: m.datos.dias_desde_registro ?? '',
    ...Object.fromEntries(Object.entries(m.datos.usuario ?? {}).map(([k, v]) => [`usuario_${k}`, v])),
    precio_mostrado: m.datos.precio?.monto ?? '',
    moneda_mostrada: m.datos.precio?.moneda ?? '',
    pestana: m.datos.pestana ?? '',
    idioma: m.datos.contexto?.idioma ?? '',
    celular: m.datos.contexto?.celular ? 1 : 0,
    hora_local: m.datos.contexto?.hora_local ?? '',
    dia_semana: m.datos.contexto?.dia_semana ?? '',
    llego_desde: m.datos.contexto?.llegada?.desde ?? '',
    utm_source: m.datos.contexto?.llegada?.utm_source ?? '',
    ...Object.fromEntries(Object.entries(m.datos.banderas ?? {}).map(([k, v]) => [`bandera_${k}`, v]))
  }))

  const cuenta = {}
  for (const f of personas) cuenta[f.resultado] = (cuenta[f.resultado] ?? 0) + 1
  return { personas, momentos, banderas: servidor.banderas, cuenta }
}

const COLUMNAS_SERVIDOR = [
  'imagenes', 'errores', 'primera_imagen', 'ultima_imagen', 'dias_con_imagenes', 'imagenes_explicitas', 'imagenes_con_personaje',
  'imagenes_con_texto', 'imagenes_con_estilo', 'imagenes_con_prompt_mejorado', 'imagenes_con_prompt_traducido', 'largo_medio_del_prompt', 'calificacion_media', 'imagenes_faceid',
  'intentos_fallidos_de_gpu', 'imagenes_gratis_sin_cuenta', 'primera_visita_sin_cuenta', 'oferta_disparada_por', 'oferta_primera_vez',
  'oferta_ultima_vez', 'veces_que_vio_la_oferta', 'clics_en_comprar', 'cancelaciones', 'primer_clic_en_comprar', 'ultimo_clic_en_comprar'
]

/** Filas planas → texto CSV (con todas las columnas que aparezcan en alguna fila). */
export function aCsv(filas) {
  const columnas = []
  for (const f of filas) for (const c of Object.keys(f)) if (!columnas.includes(c)) columnas.push(c)
  const celda = (v) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return [columnas.join(','), ...filas.map((f) => columnas.map((c) => celda(f[c])).join(','))].join('\r\n')
}

export function descargar(nombre, texto) {
  // Con BOM, para que Excel lea bien los acentos.
  const url = URL.createObjectURL(new Blob(['\ufeff', texto], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
