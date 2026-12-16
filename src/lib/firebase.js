import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore, doc, setDoc, getDoc, collection, addDoc, increment, query, where, getDocs, deleteField, onSnapshot } from 'firebase/firestore'
import { dbQuota } from './firebaseQuota'
import { precioDePais } from './precios'
import { proveedores, process_cost, process_margin, api_cost } from './proveedores'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
}

const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)

// Variable global para ambiente de Stripe (se carga desde Firestore)
let USE_STRIPE_DEV = false // Default: PROD

// Variables globales para verbosidad (se cargan desde Firestore)
export let VERBOSE_PROD = false // Default: sin logs en producción
export let VERBOSE_DEV = true // Default: con logs en desarrollo

// Función para obtener configuración desde Firestore
export async function cargarConfiguracionStripe() {
  try {
    console.log('🔧 Cargando configuración de Stripe desde Firestore...')
    const configDocRef = doc(db, 'configuraciones', 'stripe')
    const configSnap = await getDoc(configDocRef)
    
    if (configSnap.exists()) {
      const data = configSnap.data()
      // amb_stripe puede ser 'dev' o 'prod'
      USE_STRIPE_DEV = data.amb_stripe === 'dev'
      console.log(`✅ Configuración cargada: Stripe ${USE_STRIPE_DEV ? 'DEV' : 'PROD'} (amb_stripe: ${data.amb_stripe})`)
    } else {
      console.warn('⚠️ No se encontró documento de configuración, usando PROD por default')
    }
  } catch (error) {
    console.error('❌ Error cargando configuración de Stripe:', error)
  }
}

// Escucha en tiempo real la configuración de verbosidad desde Firestore
export function escucharConfiguracionVerbose(onChangeCallback) {
  const configDocRef = doc(db, 'configuraciones', 'verbose')
  
  const unsubscribe = onSnapshot(configDocRef, (snap) => {
    if (snap.exists()) {
      const data = snap.data()
      VERBOSE_PROD = data['verbose-prod'] ?? false
      VERBOSE_DEV = data['verbose-dev'] ?? true
    } else {
      VERBOSE_PROD = false
      VERBOSE_DEV = true
    }
    if (onChangeCallback) onChangeCallback(VERBOSE_PROD, VERBOSE_DEV)
  }, (error) => {
    console.error('❌ Error escuchando configuración de verbosidad:', error)
  })
  
  return unsubscribe
}

// Función para obtener URL de Stripe Kraken según configuración
export function getStripeKrakenURL() {
  return USE_STRIPE_DEV
    ? 'https://moibe-stripe-kraken-dev.hf.space/creaLinkSesion/'
    : 'https://moibe-stripe-kraken-prod.hf.space/creaLinkSesion/'
}

// Las bitácoras (generaciones, calificaciones, action_call, embudo de compra) se guardan en la SQLite
// de esta misma app, por rutas /api que exigen la sesión de Firebase. Antes iban a un MariaDB externo.
async function postApi(ruta, cuerpo) {
  const usuario = auth.currentUser
  return fetch(`/api${ruta}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(usuario ? { Authorization: `Bearer ${await usuario.getIdToken()}` } : {})
    },
    body: JSON.stringify(cuerpo)
  })
}

// Función para obtener la cuota disponible de un proveedor (desde flux-ia-182)
async function getQuotaForProvider(proveedor) {
  try {
    const quotaDocRef = doc(dbQuota, 'power', proveedor)
    const docSnap = await getDoc(quotaDocRef)
    if (docSnap.exists()) {
      return docSnap.data().segundos || 0
    }
    return 0
  } catch (error) {
    console.error(`Error al obtener cuota de ${proveedor}:`, error)
    return 0
  }
}

// Para /admin: la cuota de una cuenta tal como está en Firestore (flux-ia-182, power/<cuenta>).
// `segundos` es el contador de hoy y `recarga` (campo recarga_diaria) el valor al que lo regresa
// cada día el cron de sulku_cuota, que anota la hora en `ultima_recarga` (aquí `ultimaRecarga`,
// en milisegundos). Cualquiera de los tres es null si el documento no lo trae.
// Lanza si la lectura falla, para no confundir "no se pudo leer" con "no existe".
export async function leerCuotaHf(proveedor) {
  return interpretarCuota(await getDoc(doc(dbQuota, 'power', proveedor)))
}

/**
 * Avisa con la cuota de la cuenta (lo mismo que leerCuotaHf) cada vez que cambia en Firestore, y una
 * vez al empezar. Devuelve con qué dejar de escuchar. Si Firestore falla, deja de avisar sin más.
 */
export function escucharCuotaHf(proveedor, alCambiar) {
  return onSnapshot(
    doc(dbQuota, 'power', proveedor),
    (docSnap) => {
      // Un primer aviso de la caché sin el documento no quiere decir que no exista: se espera al servidor.
      if (docSnap.metadata.fromCache && !docSnap.exists()) return
      alCambiar(interpretarCuota(docSnap))
    },
    (err) => console.warn(`Se dejó de escuchar la cuota de ${proveedor}:`, err?.code || err)
  )
}

function interpretarCuota(docSnap) {
  const datos = docSnap.exists() ? docSnap.data() : {}
  const numero = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  const fecha = (v) => (typeof v?.toMillis === 'function' ? v.toMillis() : null)
  return {
    existe: docSnap.exists(),
    segundos: numero(datos.segundos),
    recarga: numero(datos.recarga_diaria),
    ultimaRecarga: fecha(datos.ultima_recarga)
  }
}

// Para /admin: fija el contador y/o la recarga diaria de una cuenta. Solo toca los campos que
// recibe (y crea el documento si la cuenta todavía no tiene). Lanza si Firestore lo rechaza.
export async function guardarCuotaHf(proveedor, { segundos, recarga } = {}) {
  const cambios = {}
  if (segundos !== undefined) cambios.segundos = segundos
  if (recarga !== undefined) cambios.recarga_diaria = recarga
  if (Object.keys(cambios).length === 0) return
  await setDoc(doc(dbQuota, 'power', proveedor), cambios, { merge: true })
}

// Función para actualizar la cuota de un proveedor (en flux-ia-182)
async function updateQuotaForProvider(proveedor, segundosRestantes) {
  try {
    const quotaDocRef = doc(dbQuota, 'power', proveedor)
    await setDoc(quotaDocRef, { segundos: segundosRestantes }, { merge: true })
  } catch (error) {
    console.error(`Error al actualizar cuota de ${proveedor}:`, error)
  }
}

// Cuentas que tienen token en el servidor (GET /api/proveedores), en el orden de proveedores.js.
// Así nunca se elige una cuenta sin token, y al agregar su HF_TOKEN_<NOMBRE> al .env entra sola.
// Si la consulta falla se usan todas y se vuelve a preguntar en la siguiente generación.
let proveedoresActivosPromesa = null
function proveedoresActivos() {
  if (!proveedoresActivosPromesa) {
    proveedoresActivosPromesa = fetch('/api/proveedores')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((datos) => {
        if (!Array.isArray(datos?.proveedores)) throw new Error('respuesta sin lista de proveedores')
        console.log(`🔑 Proveedores con token: ${datos.proveedores.join(', ') || 'ninguno'}${datos.costo ? ' (+ costo)' : ''}`)
        return proveedores.filter((p) => datos.proveedores.includes(p))
      })
      .catch((err) => {
        console.warn('⚠️ No se pudo saber qué proveedores tienen token; se usan todos:', err)
        proveedoresActivosPromesa = null
        return proveedores
      })
  }
  return proveedoresActivosPromesa
}

// Función revisor de cuotas (similar a Python)
export async function revisorCuotas() {
  console.log('🔍 Revisando cuotas de proveedores...')

  const activos = await proveedoresActivos()
  const totalElementos = activos.length

  for (let indice = 0; indice < activos.length; indice++) {
    const proveedor = activos[indice]
    console.log(`📊 Revisando: ${proveedor}`)
    
    const quotaDisponible = await getQuotaForProvider(proveedor)
    console.log(`   Servidor ${proveedor}: ${quotaDisponible} segundos disponibles`)
    
    if (quotaDisponible > process_cost) {
      console.log(`✅ Servidor seleccionado: ${proveedor} (${quotaDisponible} segundos)`)
      
      // Si es el último elemento, revisar si necesita encendido preventivo
      if (indice === totalElementos - 1) {
        console.log('⚠️  Último elemento - verificando encendido preventivo')
        const quotasRestantes = quotaDisponible - process_cost
        console.log(`   Cuota después del proceso: ${quotasRestantes}`)
        
        if (quotasRestantes < process_margin) {
          console.log('🔥 Activando encendido preventivo (crédito costo)')
          // Aquí iría la lógica para activar un nuevo crédito
          // Por ahora solo lo registramos
        }
      }
      
      // NO actualizar cuota aquí - se hará DESPUÉS de que se genere la imagen exitosamente
      return {
        proveedor: proveedor,
        quotaDisponible: quotaDisponible,
        quotaUsada: process_cost
      }
    }
  }
  
  // Si llegó aquí, ninguno tiene cuota suficiente
  console.log('❌ Ningún proveedor tiene cuota suficiente - usando crédito COSTO')
  return {
    proveedor: 'costo',
    quotaDisponible: 0,
    quotaUsada: api_cost
  }
}

// Exportar función para actualizar cuota (se llamará después de generar imagen)
export async function actualizarCuotaDespuesDeGenerar(proveedor, quotaDisponible) {
  if (proveedor === 'costo') {
    console.log('⏭️  No se actualiza cuota para proveedor "costo"')
    return
  }
  
  console.log(`💾 Actualizando cuota de ${proveedor}: ${quotaDisponible} → ${quotaDisponible - process_cost}`)
  await descontarCuota(proveedor)
}

// Le resta al contador de la cuenta lo que cuesta una imagen. Es una resta, no un valor fijo: en una
// comparación salen varias imágenes a la vez con la misma cuenta y cada una descuenta la suya.
export async function descontarCuota(proveedor, veces = 1) {
  if (!proveedor || proveedor === 'costo') return
  try {
    await setDoc(doc(dbQuota, 'power', proveedor), { segundos: increment(-process_cost * veces) }, { merge: true })
  } catch (error) {
    console.error(`Error al descontar cuota de ${proveedor}:`, error)
  }
}

export async function marcarProveedorSinCuota(proveedor) {
  if (!proveedor || proveedor === 'costo') {
    return
  }
  console.log(`🚫 Marcando proveedor sin cuota: ${proveedor}`)
  await updateQuotaForProvider(proveedor, 0)
}

// Función para detectar país por IP
async function detectCountryByIP() {
  try {
    const response = await fetch('https://ipapi.co/json/')
    const data = await response.json()
    return data.country_code || null
  } catch (error) {
    console.error('❌ Error detectando país por IP:', error)
    return null
  }
}

// Función para actualizar ritmo en documento del usuario
export async function actualizarRitmo(user) {
  try {
    if (!user || !user.uid) {
      console.warn('⚠️ Usuario no disponible para actualizar ritmo')
      return false
    }

    const userDocRef = await getUserDocRefByUid(user.uid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario para:', user.uid)
      return false
    }
    
    const userDocSnap = await getDoc(userDocRef)
    
    if (userDocSnap.exists()) {
      const userData = userDocSnap.data()
      const usos = userData.usos || 0
      const fechaRegistro = userData.fecha_registro
      const ritmo = calcularRitmo(usos, fechaRegistro)
      
      await setDoc(userDocRef, { ritmo: ritmo }, { merge: true })
      console.log(`📊 Ritmo actualizado en Firestore: ${ritmo}`)
      return true
    } else {
      console.warn('⚠️ Documento de usuario no existe')
      return false
    }
  } catch (error) {
    console.error('❌ Error actualizando ritmo:', error)
    return false
  }
}

export async function actualizarUltimoUso(user) {
  try {
    if (!user || !user.uid) {
      console.warn('⚠️ Usuario no disponible para actualizar último uso')
      return false
    }

    const userDocRef = await getUserDocRefByUid(user.uid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario para:', user.uid)
      return false
    }
    
    const ahora = new Date().toISOString()
    await setDoc(userDocRef, { ultimo_uso: ahora }, { merge: true })
    console.log(`⏰ Último uso actualizado en Firestore: ${ahora}`)
    return true
  } catch (error) {
    console.error('❌ Error actualizando último uso:', error)
    return false
  }
}

export function calcularRitmo(usos, fechaRegistro) {
  try {
    if (!usos || usos === 0) {
      console.warn('⚠️ Usos no disponibles para calcular ritmo')
      return 0
    }
    
    if (!fechaRegistro) {
      console.warn('⚠️ fecha_registro no disponible para calcular ritmo')
      return 0
    }
    
    const fecha = new Date(fechaRegistro)
    if (isNaN(fecha.getTime())) {
      console.warn('⚠️ fecha_registro inválida:', fechaRegistro)
      return 0
    }
    
    const ahora = new Date()
    const diferenciaMs = ahora - fecha
    const diasTranscurridos = diferenciaMs / (1000 * 60 * 60 * 24)
    const diasRedondeados = Math.round(diasTranscurridos)
    const ritmo = usos / diasTranscurridos
    
    // Logs desglosados paso a paso
    console.log('📅 Fecha de registro:', fecha.toISOString())
    console.log('📅 Fecha actual:', ahora.toISOString())
    console.log('📅 Diferencia en ms:', diferenciaMs)
    console.log(`📅 Días transcurridos: ${diasRedondeados} ${diasRedondeados === 1 ? 'día' : 'días'}`)
    console.log(`📊 Cálculo: ${usos} ÷ ${diasTranscurridos.toFixed(4)} = ${ritmo.toFixed(4)}`)
    
    // Evitar división por cero si es el primer día
    if (diasTranscurridos < 1) return parseFloat(usos)
    
    return parseFloat(ritmo.toFixed(2))
  } catch (error) {
    console.error('❌ Error calculando ritmo:', error)
    return 0
  }
}

// Función helper para obtener documento de usuario por su uid (ahora es un campo, no el ID del doc)
export async function getUserDocRefByUid(userUid) {
  try {
    // Primero intenta buscar por campo uid (usuarios nuevos)
    const q = query(collection(db, 'usuarios_ig'), where('uid', '==', userUid))
    const querySnapshot = await getDocs(q)
    if (!querySnapshot.empty) {
      return querySnapshot.docs[0].ref
    }
    
    // Si no encuentra, intenta buscar por ID del documento (usuarios viejos)
    const oldDocRef = doc(db, 'usuarios_ig', userUid)
    const oldDocSnap = await getDoc(oldDocRef)
    if (oldDocSnap.exists()) {
      return oldDocRef
    }
    
    return null
  } catch (error) {
    console.error('❌ Error buscando documento de usuario por uid:', error)
    return null
  }
}

// Función para limpiar campos de debug
export async function limpiarCamposDebug(userUid) {
  try {
    console.log('🧹 Limpiando campos de debug del usuario:', userUid)
    const userDocRef = await getUserDocRefByUid(userUid)
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario:', userUid)
      return false
    }
    
    await setDoc(userDocRef, {
      racha: deleteField(),
      _debug_force_update: deleteField()
    }, { merge: true })
    console.log('✅ Campos de debug eliminados')
    return true
  } catch (error) {
    console.error('❌ Error limpiando campos de debug:', error)
    return false
  }
}

// Función para asegurar que usuarios existentes tengan los campos open_use, creditos y streak
export async function asegurarCamposUsuario(userUid) {
  try {
    console.log('🔍 Buscando usuario con uid:', userUid)
    const userDocRef = await getUserDocRefByUid(userUid)
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario:', userUid)
      return false
    }
    
    console.log('📍 Documento encontrado en path:', userDocRef.path)
    const docSnap = await getDoc(userDocRef)
    if (!docSnap.exists()) {
      console.warn('⚠️ El documento no existe:', userUid)
      return false
    }
    
    const userData = docSnap.data()
    console.log('📋 Datos actuales del usuario:', Object.keys(userData))
    const fieldsToAdd = {}
    
    // Verificar y agregar campos faltantes
    if (!userData.hasOwnProperty('open_use')) {
      fieldsToAdd.open_use = true
    }
    if (!userData.hasOwnProperty('creditos')) {
      fieldsToAdd.creditos = 0
    }
    if (!userData.hasOwnProperty('streak')) {
      fieldsToAdd.streak = 1
    }
    if (!userData.hasOwnProperty('action_call')) {
      fieldsToAdd.action_call = false
    }
    if (!userData.hasOwnProperty('esta_hora')) {
      fieldsToAdd.esta_hora = 0
    }
    if (!userData.hasOwnProperty('ultima_generacion_hora')) {
      fieldsToAdd.ultima_generacion_hora = null
    }
    if (!userData.hasOwnProperty('fecha_registro')) {
      fieldsToAdd.fecha_registro = new Date().toISOString()
    }
    if (!userData.hasOwnProperty('lifetime')) {
      fieldsToAdd.lifetime = false
    }
    if (!userData.hasOwnProperty('counter_personaje')) {
      fieldsToAdd.counter_personaje = 0
    }
    if (!userData.hasOwnProperty('enabled_faceid')) {
      fieldsToAdd.enabled_faceid = false
    }
    
    // Si hay campos que agregar, hacerlo
    if (Object.keys(fieldsToAdd).length > 0) {
      console.log('🔄 Agregando campos faltantes:', fieldsToAdd)
      await setDoc(userDocRef, fieldsToAdd, { merge: true })
      console.log('✅ Campos agregados exitosamente')
      return true
    } else {
      console.log('ℹ️ Todos los campos ya existen')
    }
    
    return false
  } catch (error) {
    console.error('❌ Error asegurando campos de usuario:', error)
    return false
  }
}

// Función para registrar nuevo usuario en Firestore
export async function registrarNuevoUsuario(user) {
  try {
    // Primero buscar si ya existe un documento con este uid
    const existingDocRef = await getUserDocRefByUid(user.uid)
    
    if (existingDocRef) {
      console.log('ℹ️  Usuario existente:', user.uid)
      return false
    }
    
    // Quien venía usando las imágenes gratis sin cuenta y luego entró con Google conserva su uid; por
    // si su correo y nombre aún no se copiaron al usuario, se toman de la cuenta de Google vinculada.
    const google = user.providerData?.find((p) => p.providerId === 'google.com')
    const email = user.email || google?.email || null
    const displayName = user.displayName || google?.displayName || 'Usuario'

    // Si no existe, crear uno nuevo con ID timestamp-email
    const invertedTimestamp = 9999999999 - Math.floor(Date.now() / 1000)
    const docId = `${invertedTimestamp}-${email}`
    const userDocRef = doc(db, 'usuarios_ig', docId)
    
    // Detectar país por IP
    const country_ip = await detectCountryByIP()
    if (country_ip) {
      localStorage.setItem('country_ip', country_ip)
    }
    
    // Detectar país por header (misma API, diferente key)
    const country_header = country_ip // Mismo valor, diferente storage key
    if (country_header) {
      localStorage.setItem('country_header', country_header)
    }

    // Captar GA Client ID (inyectado por Tag Manager)
    const gaClient = window.gaGlobal?.vid || null
    if (gaClient) {
      console.log('📊 GA Client detectado:', gaClient)
    } else {
      console.warn('⚠️ GA Client NO detectado')
    }

    await setDoc(userDocRef, {
      uid: user.uid,  // Guardar uid como campo para búsquedas futuras
      displayName,
      email,
      fecha_registro: new Date().toISOString(),
      usos: 0,  // Inicializar contador de imágenes generadas
      country_ip: country_ip || null,
      country_header: country_header || null,
      gaClient: gaClient,
      explicit_counter: 0,  // Inicializar contador de contenido explícito
      open_use: true,  // Acceso abierto
      creditos: 0,  // Créditos iniciales
      streak: 1,  // Racha inicial
      action_call: false,  // Flag de acción
      esta_hora: 0,  // Contador de acciones esta hora
      ultima_generacion_hora: null,  // Timestamp de la última generación
      lifetime: false,  // Plan lifetime
      counter_personaje: 0,  // Contador de personajes generados
      enabled_faceid: false  // FaceID habilitado
    })
    console.log('✅ Nuevo usuario registrado:', user.uid, '| País:', country_ip, '| GA:', gaClient)
    return true
  } catch (error) {
    console.error('❌ Error registrando usuario:', error)
    return false
  }
}
export async function saveCounterToFirestore(userId, counterValue) {
  try {
    const userDocRef = doc(db, 'usuarios_ig', userId)
    await setDoc(userDocRef, {
      counterValue: counterValue,
      lastSaved: new Date().toISOString()
    }, { merge: true })
    return { success: true, message: 'Contador guardado correctamente' }
  } catch (error) {
    console.error('Error al guardar el contador:', error)
    return { success: false, message: error.message }
  }
}

export async function getCounterFromFirestore(userId) {
  try {
    const userDocRef = doc(db, 'usuarios_ig', userId)
    const docSnap = await getDoc(userDocRef)
    if (docSnap.exists()) {
      return docSnap.data().counterValue || 0
    }
    return 0
  } catch (error) {
    console.error('Error al obtener el contador:', error)
    return 0
  }
}

// Función para contar generaciones en la última hora sin usar log_ig
export async function actualizarEstahora(userUid) {
  try {
    const userDocRef = await getUserDocRefByUid(userUid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario:', userUid)
      return false
    }
    
    const docSnap = await getDoc(userDocRef)
    if (!docSnap.exists()) {
      console.warn('⚠️ El documento no existe:', userUid)
      return false
    }
    
    const userData = docSnap.data()
    const ahora = new Date()
    const ultimaGeneracionHora = userData.ultima_generacion_hora ? new Date(userData.ultima_generacion_hora) : null
    let estahora = userData.esta_hora || 0
    
    // Si la última generación fue hace más de 1 hora, resetear contador
    if (ultimaGeneracionHora) {
      const diferencia = ahora.getTime() - ultimaGeneracionHora.getTime()
      const unaHoraMs = 60 * 60 * 1000
      
      if (diferencia > unaHoraMs) {
        // Más de 1 hora, resetear a 1
        estahora = 1
      } else {
        // Menos de 1 hora, incrementar
        estahora += 1
      }
    } else {
      // Primera generación, establecer a 1
      estahora = 1
    }
    
    // Actualizar documento con new count y timestamp
    await setDoc(userDocRef, { 
      esta_hora: estahora,
      ultima_generacion_hora: ahora.toISOString()
    }, { merge: true })
    
    console.log(`⏰ Campo esta_hora actualizado a: ${estahora}`)
    return true
  } catch (error) {
    console.error('❌ Error actualizando esta_hora:', error)
    return false
  }
}

// Función para guardar log de generación de imagen
export async function guardarLogGeneracion(user, prompt, seed, proveedor) {
  try {
    const logRef = collection(db, 'log_ig')
    // Timestamp invertido para que los más recientes aparezcan primero
    const invertedTimestamp = (9999999999999 - Date.now()).toString()
    const docId = `${invertedTimestamp}_${user.uid.slice(0, 8)}`
    
    await setDoc(doc(db, 'log_ig', docId), {
      uid: user.uid,
      displayName: user.displayName || 'Usuario',
      email: user.email,
      prompt: prompt,
      seed: seed,
      proveedor: proveedor,
      fecha_creacion: new Date().toISOString()
    })
    console.log('📝 Log generación guardado')
    return true
  } catch (error) {
    console.error('❌ Error guardando log:', error)
    return false
  }
}

// Función para guardar log de errores
export async function guardarLogError(user, prompt, errorMessage, proveedorIntentado) {
  try {
    const logErrorRef = collection(db, 'log_errores_ig')
    await addDoc(logErrorRef, {
      uid: user.uid,
      displayName: user.displayName || 'Usuario',
      email: user.email,
      prompt: prompt,
      error_message: errorMessage,
      proveedor_intentado: proveedorIntentado,
      fecha_error: new Date().toISOString()
    })
    console.log('⚠️  Log de error guardado')
    return true
  } catch (error) {
    console.error('❌ Error guardando log de error:', error)
    return false
  }
}

// Función para incrementar el contador de usos (imágenes generadas)
export async function incrementarUsos(user) {
  try {
    if (!user || !user.uid) {
      console.warn('⚠️ Usuario no disponible para incrementar usos')
      return false
    }

    const userDocRef = await getUserDocRefByUid(user.uid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario para:', user.uid)
      return false
    }

    await setDoc(userDocRef, { usos: increment(1) }, { merge: true })
    console.log('✅ Contador de usos incrementado')
    return true
  } catch (error) {
    console.error('❌ Error incrementando usos:', error)
    return false
  }
}

export async function restarCredito(user) {
  try {
    if (!user || !user.uid) {
      console.warn('⚠️ Usuario no disponible para restar crédito')
      return false
    }

    const userDocRef = await getUserDocRefByUid(user.uid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario para:', user.uid)
      return false
    }

    await setDoc(userDocRef, { creditos: increment(-1) }, { merge: true })
    console.log('💳 Crédito restado exitosamente')
    return true
  } catch (error) {
    console.error('❌ Error restando crédito:', error)
    return false
  }
}

// Función para registrar generación en MariaDB via FastAPI
export async function registrarGeneracionEnAPI(user, prompt, seed, proveedor, classification, estilos = [], estadoCaravaggio = 'sin estilo agregado') {
  try {
    const apiUrl = '/api' // bitácoras: rutas de esta misma app (SQLite)
    console.log('🎨 registrarGeneracionEnAPI recibió estilos:', estilos)
    console.log('🎨 registrarGeneracionEnAPI recibió estadoCaravaggio:', estadoCaravaggio)
    if (!apiUrl) {
      console.warn('⚠️ VITE_API_URL no configurado')
      return false
    }

    // Obtener país y usos: primero desde localStorage/Firestore
    let pais = localStorage.getItem('country_ip')
    let usos = 1
    let ritmo = 0
    let fechaRegistro = null

    if (user.isAnonymous) {
      // Sin cuenta (imágenes gratis) no hay documento en Firestore del que sacar país y usos.
      pais = pais || 'Desconocido'
    } else if (!pais) {
      try {
        const userDocRef = await getUserDocRefByUid(user.uid)
        if (userDocRef) {
          const userDocSnap = await getDoc(userDocRef)
          if (userDocSnap.exists()) {
            const userData = userDocSnap.data()
            console.log('👤 Datos del usuario:', userData)
            // Intentar primero country_header, luego country_ip
            pais = userData.country_header || userData.country_ip || 'Desconocido'
            // Obtener usos tal cual está en Firestore
            usos = userData.usos || 1
            // Obtener fecha_registro para calcular ritmo
            fechaRegistro = userData.fecha_registro
            ritmo = calcularRitmo(usos, fechaRegistro)
            console.log(`📊 Ritmo calculado: ${ritmo}`)
          } else {
            pais = 'Desconocido'
          }
        } else {
          pais = 'Desconocido'
        }
      } catch (error) {
        console.warn('⚠️ No se pudo obtener país y usos de Firestore:', error)
        pais = 'Desconocido'
      }
    } else {
      // Si el país está en localStorage, igual obtener usos de Firestore
      try {
        const userDocRef = await getUserDocRefByUid(user.uid)
        if (userDocRef) {
          const userDocSnap = await getDoc(userDocRef)
          if (userDocSnap.exists()) {
            const userData = userDocSnap.data()
            console.log('👤 Datos del usuario:', userData)
            usos = userData.usos || 1
            fechaRegistro = userData.fecha_registro
            ritmo = calcularRitmo(usos, fechaRegistro)
            console.log(`📊 Ritmo calculado: ${ritmo}`)
          }
        }
      } catch (error) {
        console.warn('⚠️ No se pudo obtener usos de Firestore:', error)
      }
    }

    // Construir prompt_type y prompt_eval basado en clasificación
    let prompt_type = 'clasificador inactivo'
    let prompt_eval = null
    if (classification && classification.ok && classification.labels && classification.labels.length > 0) {
      // Orden predefinido para consistencia en búsquedas
      const labelOrder = ['explicit', 'specific_character', 'text_heavy', 'normal']
      let sortedLabels = classification.labels.sort((a, b) => 
        labelOrder.indexOf(a) - labelOrder.indexOf(b)
      )
      
      // Si hay múltiples labels y uno es "normal", removerlo (no es necesario acompañado de otros)
      if (sortedLabels.length > 1) {
        sortedLabels = sortedLabels.filter(label => label !== 'normal')
      }
      
      prompt_type = sortedLabels.join(', ')
      prompt_eval = (classification.reasons && classification.reasons.length > 0) ? classification.reasons[0] : null
    }

    const payload = {
      uid: user.uid,
      display_name: user.displayName || 'Usuario',
      correo: user.email,
      pais: pais,
      prompt: prompt,
      seed: seed,
      proveedor: proveedor,
      usos: usos,
      ritmo: ritmo,
      prompt_type: prompt_type,
      prompt_eval: prompt_eval,
      estilo: (Array.isArray(estilos) && estilos.length > 0) ? estilos.join(', ') : null,
      estilo_agregado: estadoCaravaggio
    }

    console.log('📤 Payload a enviar:', payload)

    const response = await postApi('/registrar', payload)

    if (!response.ok) {
      console.warn(`⚠️ Error registrando en API: ${response.status}`)
      return { ok: false, id: null }
    }

    const data = await response.json()
    console.log('✅ Generación registrada en MariaDB')
    console.log('📝 Respuesta completa:', data)
    const registroId = data.data?.id
    console.log('📝 ID extraído:', registroId)
    return { ok: true, id: registroId }
  } catch (error) {
    console.error('❌ Error registrando en API:', error)
    return { ok: false, id: null }
  }
}

// Función para incrementar contador de prompts explícitos
export async function incrementarExplicitCounter(user) {
  try {
    if (!user || !user.uid) {
      console.warn('⚠️ Usuario no disponible para incrementar explicit_counter')
      return false
    }

    const userDocRef = await getUserDocRefByUid(user.uid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario para:', user.uid)
      return false
    }
    
    // Obtener el documento actual
    const userDocSnap = await getDoc(userDocRef)
    
    if (userDocSnap.exists()) {
      // Si existe, incrementar el contador
      const currentCount = userDocSnap.data().explicit_counter || 0
      await setDoc(userDocRef, { explicit_counter: currentCount + 1 }, { merge: true })
    } else {
      // Si no existe el documento, crearlo con explicit_counter = 1
      await setDoc(userDocRef, { explicit_counter: 1 }, { merge: true })
    }

    console.log('📊 Contador explícito incrementado')
    return true
  } catch (error) {
    console.error('❌ Error incrementando explicit_counter:', error)
    return false
  }
}

// Función para incrementar contador de prompts de personajes específicos
export async function incrementarCounterPersonaje(user) {
  try {
    if (!user || !user.uid) {
      console.warn('⚠️ Usuario no disponible para incrementar counter_personaje')
      return false
    }

    const userDocRef = await getUserDocRefByUid(user.uid)
    
    if (!userDocRef) {
      console.warn('⚠️ No se encontró documento de usuario para:', user.uid)
      return false
    }
    
    // Obtener el documento actual
    const userDocSnap = await getDoc(userDocRef)
    
    if (userDocSnap.exists()) {
      // Si existe, incrementar el contador
      const currentCount = userDocSnap.data().counter_personaje || 0
      await setDoc(userDocRef, { counter_personaje: currentCount + 1 }, { merge: true })
    } else {
      // Si no existe el documento, crearlo con counter_personaje = 1
      await setDoc(userDocRef, { counter_personaje: 1 }, { merge: true })
    }

    console.log('👤 Contador de personajes incrementado')
    return true
  } catch (error) {
    console.error('❌ Error incrementando counter_personaje:', error)
    return false
  }
}

// Función para registrar acción de compra en MariaDB
async function registrarActionCompra(userUid, accion) {
  try {
    console.log(`📤 Registrando ${accion} en funel_compra...`)
    
    // Obtener datos del usuario
    const userDocRef = await getUserDocRefByUid(userUid)
    if (!userDocRef) {
      console.warn('⚠️ No se encontró referencia del usuario')
      return false
    }
    
    const userDocSnap = await getDoc(userDocRef)
    if (!userDocSnap.exists()) {
      console.warn('⚠️ No se encontró documento del usuario')
      return false
    }
    
    const userData = userDocSnap.data()
    const usuarioNombre = userDocRef.id // timestamp-correo
    const userEmail = userData.email || 'unknown@email.com'
    const fechaActual = new Date().toISOString()
    
    const apiUrl = '/api' // bitácoras: rutas de esta misma app (SQLite)
    if (!apiUrl) {
      console.warn('⚠️ URL de API no configurada')
      return false
    }
    
    const response = await postApi('/funel-compra', {
        usuario: usuarioNombre,
        mail: userEmail,
        accion: accion,
        fecha: fechaActual
      })
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}))
      console.error(`❌ Error registrando ${accion}:`, errorData)
      return false
    }
    
    const result = await response.json()
    console.log(`✅ ${accion} registrado exitosamente en funel_compra:`, result)
    return true
  } catch (error) {
    console.error(`❌ Error en registrarActionCompra (${accion}):`, error)
    return false
  }
}

// Función para marcar click en botón de compra
export async function marcarClickBuy(userUid) {
  try {
    console.log('🛒 Registrando click_buy para usuario:', userUid)
    
    // Registrar en MariaDB
    await registrarActionCompra(userUid, 'click_buy')
    return true
  } catch (error) {
    console.error('❌ Error marcando click_buy:', error)
    return false
  }
}

// Función para marcar cancelación de compra
export async function marcarCancelBuy(userUid) {
  try {
    console.log('❌ Registrando cancel_buy para usuario:', userUid)
    
    // Registrar en MariaDB
    await registrarActionCompra(userUid, 'cancel_buy')
    return true
  } catch (error) {
    console.error('❌ Error marcando cancel_buy:', error)
    return false
  }
}
export async function registrarErrorEnAPI(user, prompt, errorMessage, proveedor) {
  try {
    const apiUrl = '/api' // bitácoras: rutas de esta misma app (SQLite)
    if (!apiUrl) {
      console.warn('⚠️ VITE_API_URL no configurado')
      return false
    }

    // Obtener país: primero desde localStorage, si no está, desde Firestore (sin cuenta no hay documento)
    let pais = localStorage.getItem('country_ip')
    if (user.isAnonymous) {
      pais = pais || 'Desconocido'
    } else if (!pais) {
      try {
        const userDocRef = await getUserDocRefByUid(user.uid)
        if (userDocRef) {
          const userDocSnap = await getDoc(userDocRef)
          if (userDocSnap.exists()) {
            pais = userDocSnap.data().country_header || userDocSnap.data().country_ip || 'Desconocido'
          } else {
            pais = 'Desconocido'
          }
        } else {
          pais = 'Desconocido'
        }
      } catch (error) {
        console.warn('⚠️ No se pudo obtener país de Firestore:', error)
        pais = 'Desconocido'
      }
    }

    const payload = {
      uid: user.uid,
      display_name: user.displayName || 'Usuario',
      correo: user.email,
      pais: pais,
      prompt: `error: ${errorMessage}`,
      proveedor: proveedor
    }

    const response = await postApi('/registrar', payload)

    if (!response.ok) {
      console.warn(`⚠️ Error registrando error en API: ${response.status}`)
      return false
    }

    console.log('✅ Error registrado en MariaDB')
    return true
  } catch (error) {
    console.error('❌ Error registrando error en API:', error)
    return false
  }
}

// Función para guardar calificación de imagen en MariaDB
export async function guardarCalificacion(user, id, calificacionNumerica) {
  try {
    const apiUrl = '/api' // bitácoras: rutas de esta misma app (SQLite)
    if (!apiUrl) {
      console.warn('⚠️ VITE_API_URL no configurado')
      return false
    }

    if (!id) {
      console.error('❌ Error: ID de registro es null o undefined')
      return false
    }

    const payload = {
      id: id,
      calificacion: calificacionNumerica
    }

    console.log('⭐ Guardando calificación:', payload)

    const response = await postApi('/guardar-calificacion', payload)

    if (!response.ok) {
      const errorText = await response.text()
      console.warn(`⚠️ Error guardando calificación: ${response.status}`)
      console.warn('📝 Respuesta del servidor:', errorText)
      return false
    }

    console.log('✅ Calificación guardada en MariaDB')
    return true
  } catch (error) {
    console.error('❌ Error guardando calificación:', error)
    return false
  }
}

// Función para registrar acción en MariaDB
async function registrarActionEnMariaDB(userData, userUid, documentId, triggerFields = []) {
  try {
    console.log('🔴 [MARIADB] Iniciando registro de acción...')
    const apiUrl = '/api' // bitácoras: rutas de esta misma app (SQLite)
    console.log('🔴 [MARIADB] VITE_API_URL:', apiUrl)
    
    if (!apiUrl) {
      console.warn('⚠️ VITE_API_URL no configurado')
      return false
    }
    
    // Construir el trigger_action basado en los campos que fueron superados
    const triggerAction = triggerFields.length > 0 ? triggerFields.join(', ') : 'unknown'
    console.log('🔴 [MARIADB] Trigger action:', triggerAction)
    console.log('🔴 [MARIADB] Document ID (usuario):', documentId)
    
    const payload = {
      usuario: documentId,
      uid: userUid,
      displayName: userData.displayName || null,
      email: userData.email || null,
      action_call: userData.action_call ? 1 : 0,
      trigger_action: triggerAction,
      country_header: userData.country_header || null,
      country_ip: userData.country_ip || null,
      creditos: userData.creditos || 0,
      esta_hora: userData.esta_hora || 0,
      explicit_counter: userData.explicit_counter || 0,
      fecha_registro: userData.fecha_registro || null,
      gaClient: userData.gaClient || null,
      open_use: userData.open_use ? 1 : 0,
      ritmo: userData.ritmo || 0,
      streak: userData.streak || 0,
      ultima_generacion_hora: userData.ultima_generacion_hora || null,
      ultimo_uso: userData.ultimo_uso || null,
      usos: userData.usos || 0
    }
    
    console.log('🔴 [MARIADB] Payload completo:', payload)
    
    const response = await postApi('/action', payload)
    
    console.log('🔴 [MARIADB] Response status:', response.status)
    console.log('🔴 [MARIADB] Response ok:', response.ok)
    
    if (!response.ok) {
      const errorText = await response.text()
      console.error(`❌ [MARIADB] Error al registrar acción (${response.status}):`, errorText)
      return false
    }
    
    const result = await response.json()
    console.log('✅ [MARIADB] Acción registrada en MariaDB:', result)
    return true
  } catch (error) {
    console.error('❌ [MARIADB] Error registrando acción en MariaDB:', error)
    return false
  }
}

// Función para evaluar si action_call debe ser true
export async function evaluarActionCall(userUid) {
  try {
    console.log('🔍 Evaluando action_call para usuario:', userUid)
    
    // Los umbrales viven en Firestore (configuraciones/oferta) y se cambian desde /admin → «Banderas».
    // Import dinámico: banderas.js importa este archivo.
    const { leerUmbralesOferta } = await import('./banderas')
    const thresholds = await leerUmbralesOferta()
    console.log('📋 Umbrales cargados:', thresholds)
    
    // Obtener el documento del usuario
    const userDocRef = await getUserDocRefByUid(userUid)
    if (!userDocRef) {
      console.warn('⚠️ No se encontró referencia del usuario')
      return false
    }
    
    const userDocSnap = await getDoc(userDocRef)
    if (!userDocSnap.exists()) {
      console.warn('⚠️ No se encontró documento del usuario')
      return false
    }
    
    const userData = userDocSnap.data()
    // Exento: se fija desde /admin → «Usuarios», en la ficha propia, para seguir probando sin la oferta.
    if (userData.exento_oferta === true) {
      console.log('🧪 Usuario exento de la oferta de compra: no se evalúan los umbrales')
      return false
    }
    // Quien ya compró el acceso de por vida no vuelve a ver la oferta: sus contadores no bajan al
    // pagar, así que sin esto la siguiente imagen lo volvería a marcar.
    if (userData.lifetime === true) {
      console.log('♾️ Usuario con acceso de por vida: no se evalúan los umbrales')
      return false
    }
    console.log('👤 Datos del usuario:', {
      ritmo: userData.ritmo || 0,
      streak: userData.streak || 0,
      explicit_counter: userData.explicit_counter || 0,
      esta_hora: userData.esta_hora || 0
    })
    
    // Evaluar cada campo
    const evaluaciones = {
      ritmo: (userData.ritmo || 0) >= thresholds.ritmo,
      streak: (userData.streak || 0) >= thresholds.streak,
      explicit: (userData.explicit_counter || 0) >= thresholds.explicit,
      esta_hora: (userData.esta_hora || 0) >= thresholds.esta_hora
    }
    
    console.log('⚖️ Comparación:', {
      ritmo: `${userData.ritmo || 0} >= ${thresholds.ritmo} = ${evaluaciones.ritmo}`,
      streak: `${userData.streak || 0} >= ${thresholds.streak} = ${evaluaciones.streak}`,
      explicit: `${userData.explicit_counter || 0} >= ${thresholds.explicit} = ${evaluaciones.explicit}`,
      esta_hora: `${userData.esta_hora || 0} >= ${thresholds.esta_hora} = ${evaluaciones.esta_hora}`
    })
    
    // Si alguno supera, cambiar action_call a true
    const actionCallActive = evaluaciones.ritmo || evaluaciones.streak || evaluaciones.explicit || evaluaciones.esta_hora
    
    if (actionCallActive) {
      console.log('%c🚨 ACCIÓN REQUERIDA: Al menos un umbral fue superado!', 
        'background: #ff4444; color: white; padding: 8px 12px; border-radius: 4px; font-weight: bold; font-size: 14px;')
      
      // Identificar cuáles campos gatillaron la acción
      const triggerFields = Object.entries(evaluaciones)
        .filter(([_, v]) => v)
        .map(([k]) => k)
      
      console.log('%c📌 Campos que superaron umbral:', 
        'background: #ffaa00; color: black; padding: 6px 10px; border-radius: 4px; font-weight: bold;', triggerFields)
      
      // Obtener el ID del documento (nombre timestamp-correo)
      const documentId = userDocRef.id
      console.log('📄 Document ID:', documentId)
      
      // Actualizar action_call a true y open_use a false
      await setDoc(userDocRef, { 
        action_call: true,
        open_use: false 
      }, { merge: true })
      console.log('%c✅ action_call establecido a TRUE y open_use a FALSE en Firestore', 
        'background: #22aa22; color: white; padding: 6px 10px; border-radius: 4px; font-weight: bold;')
      
      // Actualizar userData localmente antes de enviar a MariaDB
      userData.action_call = true
      userData.open_use = false
      
      // Registrar la acción en MariaDB con los trigger fields
      console.log('📤 Llamando registrarActionEnMariaDB...') 
      const mariadbResult = await registrarActionEnMariaDB(userData, userUid, documentId, triggerFields)
      console.log('📤 Resultado de registrarActionEnMariaDB:', mariadbResult)
      
      return true
    } else {
      console.log('✅ Todos los campos están dentro de los límites')
      return false
    }
  } catch (error) {
    console.error('❌ Error evaluando action_call:', error)
    return false
  }
}

// Función para crear sesión de pago en Stripe Kraken
export async function crearSesionPago(userUid) {
  try {
    console.log('💳 Iniciando creación de sesión de pago...')
    
    // Obtener datos del usuario
    const userDocRef = await getUserDocRefByUid(userUid)
    if (!userDocRef) {
      console.error('❌ No se encontró referencia del usuario')
      return null
    }
    
    const userDocSnap = await getDoc(userDocRef)
    if (!userDocSnap.exists()) {
      console.error('❌ No se encontró documento del usuario')
      return null
    }
    
    const userData = userDocSnap.data()
    const userEmail = userData.email || 'unknown@email.com'
    const gaClient = userData.gaClient || null
    
    // Obtener el ID del documento (timestamp-correo)
    const documentId = userDocRef.id
    console.log('📄 Document ID:', documentId)
    
    // Obtener país: primero country_ip, luego country_header
    const userCountry = userData.country_ip || userData.country_header || 'MX'
    
    console.log('👤 Datos del usuario para pago:', {
      email: userEmail,
      documentId: documentId,
      uid: userUid,
      gaClient: gaClient,
      country: userCountry
    })
    
    // En DEV, usar price_id de prueba directamente
    let priceId, currency, amount
    
    if (USE_STRIPE_DEV) {
      priceId = 'price_1SDXvuROVpWRmEfBsAGp37kf'
      currency = 'USD'
      amount = 1
      console.log('🧪 Modo DEV: usando price_id de prueba')
    } else {
      // Cargar mapeo de precios por país
      const response = await fetch('/prices-by-country.json')
      const pricesMap = await response.json()
      console.log('📋 Mapeo de precios cargado')
      
      // Obtener el price_id según el país
      // El mismo precio que enseñó la ventana de compra (zona euro → 'EU'; país desconocido → México).
      const priceData = precioDePais(pricesMap, userCountry)
      if (!priceData) {
        console.error('❌ El catálogo de precios no trae precio para', userCountry)
        return null
      }
      if (priceData.clave !== userCountry) {
        console.warn(`⚠️ País ${userCountry} sin precio propio: se usa el de ${priceData.clave}`)
      }

      priceId = priceData.price_id
      currency = priceData.currency
      amount = priceData.amount
    }
    
    console.log('💰 Precio seleccionado:', {
      country: userCountry,
      currency: currency,
      amount: amount,
      price_id: priceId
    })
    
    // Preparar payload para Stripe Kraken - usar URLSearchParams
    const params = new URLSearchParams()
    params.append('price_id', priceId)
    params.append('customer_email', userEmail)
    params.append('customer_id', '')
    params.append('firebase_user', documentId)
    params.append('unidades', '9999')
    params.append('mode', 'payment')
    params.append('app', 'imagen')
    params.append('gaCliente', gaClient || '')
    params.append('sitio', 'crea-imagen')
    
    console.log('📤 Enviando a Stripe Kraken (URLEncoded):', {
      price_id: priceId,
      customer_email: userEmail,
      firebase_user: documentId,
      unidades: '9999',
      mode: 'payment',
      app: 'imagen',
      gaCliente: gaClient,
      sitio: 'crea-imagen'
    })
    
    // Guardar datos enviados en sessionStorage para verlos después del redirect
    sessionStorage.setItem('lastKrakenRequest', JSON.stringify({
      price_id: priceId,
      customer_email: userEmail,
      firebase_user: documentId,
      unidades: '9999',
      mode: 'payment',
      app: 'imagen',
      gaCliente: gaClient,
      sitio: 'crea-imagen',
      timestamp: new Date().toISOString()
    }))
    
    // Llamar a la API de Stripe Kraken
    const stripeKrakenURL = getStripeKrakenURL()
    console.log('🔗 Usando Stripe URL:', stripeKrakenURL)
    const stripeResponse = await fetch(stripeKrakenURL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    })
    
    if (!stripeResponse.ok) {
      const errorText = await stripeResponse.text()
      console.error(`❌ Error en respuesta de Stripe Kraken (${stripeResponse.status}):`, errorText)
      console.error('📝 Estado:', stripeResponse.status)
      console.error('📝 Headers:', stripeResponse.headers)
      return null
    }
    
    // Leer la respuesta como texto primero
    const responseText = await stripeResponse.text()
    console.log('📝 Respuesta cruda de Stripe Kraken:', responseText)
    console.log('📋 Tipo de contenido:', stripeResponse.headers.get('content-type'))
    console.log('📋 Longitud respuesta:', responseText?.length || 0)
    
    // Verificar si la respuesta está vacía o es "null"
    if (!responseText || responseText.trim() === '' || responseText.trim() === 'null') {
      console.error('❌ Respuesta inválida del servidor')
      // El kraken dice en esta cabecera en qué paso falló y con qué código de error de Stripe.
      const motivoKraken = stripeResponse.headers.get('x-kraken-motivo')
      if (motivoKraken) console.error('🧾 Motivo según Stripe Kraken: ' + motivoKraken)
      console.error('⚠️ Tu API está retornando: ' + responseText)
      console.error('⚠️ Esperaba una URL o un JSON con el link')
      return null
    }
    
    // Si la respuesta es una URL directa (string con https://)
    if (responseText.trim().startsWith('"https://') || responseText.trim().startsWith('https://')) {
      let paymentLink = responseText.trim()
      
      // Si viene entre comillas, removerlas
      if (paymentLink.startsWith('"') && paymentLink.endsWith('"')) {
        paymentLink = paymentLink.slice(1, -1)
      }
      
      console.log('✅ URL detectada directamente en respuesta')
      console.log('🔗 Link de pago obtenido:', paymentLink)
      return paymentLink
    }
    
    // Si no, intentar parsear como JSON
    let data
    try {
      data = JSON.parse(responseText)
      console.log('✅ Respuesta JSON parseada:', data)
      console.log('📋 Tipo de data:', typeof data)
      console.log('📋 Claves en respuesta:', Object.keys(data || {}))
      
      // Log detallado de cada valor
      if (data && typeof data === 'object') {
        for (const [key, value] of Object.entries(data)) {
          console.log(`  ${key}: ${value}`)
        }
      }
    } catch (parseError) {
      console.error('❌ Error parseando JSON:', parseError)
      console.error('📝 Respuesta no es JSON válido:', responseText)
      return null
    }
    
    // Obtener el link de la respuesta - intentar múltiples claves
    const paymentLink = data?.url || data?.link || data?.sessionUrl || data?.session_url || data?.checkout_session_url || data?.checkoutUrl || data?.paymentLink || data?.redirect_url || null
    
    if (!paymentLink) {
      console.error('❌ No se recibió link de pago en la respuesta')
      console.log('📋 Estructura completa de respuesta:', JSON.stringify(data, null, 2))
      console.log('📋 Claves disponibles:', Object.keys(data || {}))
      return null
    }
    
    console.log('🔗 Link de pago obtenido:', paymentLink)
    return paymentLink
    
  } catch (error) {
    console.error('❌ Error creando sesión de pago:', error)
    return null
  }
}

// Función para obtener el precio actual del usuario basado en su país
export async function obtenerPrecioActual(userUid) {
  try {
    // Obtener datos del usuario
    const userDocRef = await getUserDocRefByUid(userUid)
    if (!userDocRef) {
      console.warn('⚠️ No se encontró referencia del usuario')
      return null
    }
    
    const userDocSnap = await getDoc(userDocRef)
    if (!userDocSnap.exists()) {
      console.warn('⚠️ No se encontró documento del usuario')
      return null
    }
    
    const userData = userDocSnap.data()
    const userCountry = userData.country_ip || userData.country_header || 'MX'
    
    // En DEV, retornar precio de prueba
    if (USE_STRIPE_DEV) {
      console.log('🧪 Modo DEV: retornando precio de prueba')
      return {
        amount: 1,
        currency: 'USD',
        country: userCountry
      }
    }
    
    // Cargar mapeo de precios por país
    const response = await fetch('/prices-by-country.json')
    const pricesMap = await response.json()
    
    // Obtener el precio según el país
    const priceData = precioDePais(pricesMap, userCountry)
    
    if (!priceData) {
      console.warn('⚠️ No se encontró precio para país:', userCountry)
      return null
    }
    
    console.log('💰 Precio obtenido:', {
      country: userCountry,
      currency: priceData.currency,
      amount: priceData.amount
    })
    
    return {
      amount: priceData.amount,
      currency: priceData.currency,
      country: userCountry
    }
  } catch (error) {
    console.error('❌ Error obteniendo precio actual:', error)
    return null
  }
}
