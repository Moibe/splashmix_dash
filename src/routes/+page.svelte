<script>


  import LoginButton from '$lib/LoginButton.svelte'
  import LanguageSwitcher from '$lib/LanguageSwitcher.svelte'
  import FondoCristal from '$lib/FondoCristal.svelte'
  import Vortice from '$lib/Vortice.svelte'
  import CampoPrompt from '$lib/CampoPrompt.svelte'
  import GuiaIconos from '$lib/GuiaIconos.svelte'
  import { escucharAvisos, AVISOS_POR_OMISION } from '$lib/banderas'
  import { anotarLlegada, anotarMomento } from '$lib/estudio'
  import { user, loading } from '$lib/authStore'
  import { auth } from '$lib/firebase'
  import { conCaravaggio, ESTILOS_INSTANTID, estiloInstantid, pasarTurno } from '$lib/estiloAutomatico'
  import { signInAnonymously } from 'firebase/auth'
  import { entrarConGoogle } from '$lib/entrar'
  import { medir, medirOferta, medirCompra, compraPorConfirmar } from '$lib/analitica'
  import { generarImagen, generarImagenFlux3, generarImagenFlux3Pro, generarFamoso, quitarNombresFamosos, mejorarPrompt, postForm, postJSON, getJSON, getJSONPublico } from '$lib/api'
  import { comoSeMejoro } from '$lib/mejora'
  import { cargarReto, pedirToken } from '$lib/reto'
  import { casoDeError, SE_PUEDE_REINTENTAR, PIDEN_CUENTA } from '$lib/mensajesError'
  import { onMount, tick, untrack } from 'svelte'
  import { cuentaSugerida, descontarCuota, incrementarUsos, restarCredito, registrarGeneracionEnAPI, registrarErrorEnAPI, incrementarExplicitCounter, incrementarCounterPersonaje, getUserDocRefByUid, actualizarRitmo, actualizarUltimoUso, guardarCalificacion, asegurarCamposUsuario, limpiarCamposDebug, actualizarEstahora, evaluarActionCall, crearSesionPago, escucharAccesoDePorVida, obtenerPrecioActual, marcarClickBuy, marcarCancelBuy, cargarConfiguracionStripe, escucharConfiguracionVerbose } from '$lib/firebase'
  import { detectarEstilos } from '$lib/openaiStyleDetector'
  import { getRandomAdvice } from '$lib/adviceTexts'
  import { t, locale } from 'svelte-i18n'
  import { elegirIdioma, idiomaDe, idiomaElegidoAMano } from '$lib/i18n'
  import { getLanguageByCountry } from '$lib/countryLanguageMap'
  import { getDoc } from 'firebase/firestore'
  
  // Cargar configuraciones al iniciar la aplicación
  onMount(async () => {
    await cargarConfiguracionStripe()
    
    // Escuchar verbosidad en tiempo real desde Firestore
    escucharConfiguracionVerbose((verboseProd, verboseDev) => {
      const shouldDisable = isDev ? !verboseDev : !verboseProd
      originalConsoleLog(`🔧 Verbosidad: modo=${isDev ? 'DEV' : 'PROD'}, verbose-prod=${verboseProd}, verbose-dev=${verboseDev} → logs ${shouldDisable ? 'DESACTIVADOS' : 'ACTIVADOS'}`)
      if (shouldDisable) {
        console.log = () => {}
        console.warn = () => {}
      } else {
        console.log = originalConsoleLog
        console.warn = originalConsoleWarn
      }
    })
  })

  // Avisos (los toasts informativos): cada uno se prende o se apaga desde /admin → Banderas y el
  // cambio llega al momento. Mientras no se sepa nada de Firestore valen los de siempre.
  // Para el estudio de ventas (/admin → «Estudio»): de dónde llegó, y la foto de cada momento del embudo.
  onMount(anotarLlegada)
  const precioDe = (p) => (p ? { monto: p.amount ?? null, moneda: p.currency ?? null, pais: p.country ?? null, prueba: p.prueba === true } : null)
  const momento = (tipo, extra = {}) => $user && anotarMomento(tipo, { uid: $user.uid, avisos, idioma: $locale || '', extra: { pestana: activeTab === 'generate' ? 'imagen' : 'faceid', ...extra } })

  let avisos = $state({ ...AVISOS_POR_OMISION })
  let avisosRecibidos
  const avisosListos = new Promise((cumplir) => (avisosRecibidos = cumplir))
  onMount(() =>
    escucharAvisos((nuevos) => {
      avisos = nuevos
      avisosRecibidos()
    })
  )
  
  // Comparación FLUX.2 vs FLUX.3 (bandera «Comparar con FLUX.3»): solo para quien el servidor reconoce
  // como administrador; el servidor lo vuelve a revisar en /api/comparar.
  let esAdmin = $state(false)
  // Cuántas casillas tiene el laboratorio de InstantID (bandera «Face ID: comparar con el laboratorio»).
  let casillasLab = $state(0)
  $effect(() => {
    const uid = $user?.uid
    esAdmin = false
    casillasLab = 0
    if (!uid) return
    getJSON('/admin/yo')
      .then((r) => {
        if ($user?.uid !== uid) return
        esAdmin = r?.admin === true
        casillasLab = esAdmin && Number.isInteger(r?.casillasLab) ? r.casillasLab : 0
      })
      .catch(() => {})
  })
  // La imagen de FLUX.3 de la última generación: { estado: 'generando' | 'lista' | 'error', url,
  // segundos, prompt (el que reescribió su Space), error }. null = no se está comparando.
  let comparacion = $state(null)
  // Banderas «Mejorar el prompt con OpenAI» y «Traducir el prompt al inglés», para la imagen que se ve:
  // { modo: 'mejorar' | 'traducir', estado, prompt, motivo }. estado 'ok' = se creó con el prompt que dio
  // OpenAI (`prompt`); 'fallo' = no se pudo (`motivo`) y se creó con el original; 'igual' = se pidió
  // traducir y ya estaba en inglés. null = ninguna aplicaba. Solo se le muestra a un administrador.
  let mejora = $state(null)
  // La tercera (bandera «Comparar también con FLUX.3 Image»): FLUX.3 Image por fal.ai, de pago.
  let comparacionPro = $state(null)
  let segundosFlux2 = $state(null)
  // Si el filtro de FLUX.2 bloqueó la imagen, lo que de verdad recibió: { prompt, como, reescribir }, donde `como`
  // dice en qué cambió lo que se escribió. null = no pasó, o quien crea no es administrador.
  let promptBloqueado = $state(null)
  // Prueba «Famosos con Face ID» (bandera del mismo nombre, solo administradores): si el prompt pide a uno o
  // a varios famosos, la misma imagen con InstantID y las caras de los dos primeros, que da famouset. `famoso`: { nombres, nota, prompt,
  // aviso, fichas, sinEscena, estilo }; con `nota` no se hizo, y dice por qué; `prompt` es el que recibieron las dos
  // imágenes, con una descripción en lugar de cada nombre, y `aviso` dice por qué salieron con ellos si no se
  // pudieron quitar, o qué pasó con los demás que se nombran; `fichas` es quién salió y de quién es cada foto (con dos, de
  // izquierda a derecha); `sinEscena` = en la imagen de FLUX.2 no se vio una cara y la pose es la de su foto. null =
  // no aplica.
  let famoso = $state(null)
  let famosoImagen = $state(null) // su recuadro, desde que sale la imagen de FLUX.2
  // Comparación de Face ID (banderas «Face ID: comparar con …», solo administradores): la misma
  // petición con PuLID-FLUX y con FLUX.2, junto a la de InstantID. null = no se está comparando.
  let faceComparaPulid = $state(null)
  let faceComparaFlux2 = $state(null)
  let faceComparaKlein = $state(null)
  // FLUX.3 Image por fal.ai, de pago (bandera «Face ID: comparar con FLUX.3 Image»).
  let faceComparaPro = $state(null)
  // El mismo InstantID con RealVisXL de modelo base (bandera «Face ID: comparar con InstantID + RealVisXL»).
  let faceComparaRealvis = $state(null)
  // El InstantID de dos caras (bandera «Face ID: dos caras»): solo se pide si se subió la segunda cara.
  let faceComparaDuo = $state(null)
  // Una por casilla del laboratorio, en orden; además de lo de las otras lleva `modelo`, el modelo base
  // que dijo tener cargado su Space. [] = no se está comparando.
  let faceComparaLab = $state([])
  let segundosInstantid = $state(null)
  // En qué va la imagen de InstantID: 'vacio' (todavía no se pide), 'generando', 'lista' o 'error'.
  let estadoFaceid = $state('vacio')
  // Por qué no salió la imagen de InstantID (el mismo texto del aviso, que se va a los segundos).
  let errorFaceid = $state(null)
  // El estilo de los InstantID de Face ID (estiloInstantid), para el aviso de los administradores.
  let estiloFaceid = $state(null)
  // El modelo de cada casilla del laboratorio, para titular su recuadro desde antes de generar.
  let modelosLab = $state([])
  // Los recuadros de la comparación salen desde que se abre Face ID: mientras no haya resultado, cada
  // bandera prendida deja el suyo vacío.
  const hueco = () => ({ estado: estadoFaceid === 'generando' ? 'generando' : 'vacio', url: null, segundos: null, prompt: null, modelo: null, error: null })
  let tarjetaPulid = $derived(faceComparaPulid ?? (esAdmin && avisos.faceid_pulid === true ? hueco() : null))
  let tarjetaFlux2 = $derived(faceComparaFlux2 ?? (esAdmin && avisos.faceid_flux2 === true ? hueco() : null))
  let tarjetaRealvis = $derived(faceComparaRealvis ?? (esAdmin && avisos.faceid_realvis === true ? hueco() : null))
  let tarjetasLab = $derived(
    Array.from(
      { length: Math.max(faceComparaLab.length, esAdmin && avisos.faceid_lab === true ? casillasLab : 0) },
      (_, i) => faceComparaLab[i] ?? hueco()
    )
  )
  // Cuántos recuadros lleva la comparación de Face ID (InstantID más los que se prendieron).
  let tarjetaKlein = $derived(faceComparaKlein ?? (esAdmin && avisos.faceid_klein_2k === true ? hueco() : null))
  let tarjetaPro = $derived(faceComparaPro ?? (esAdmin && avisos.faceid_flux3_pro === true ? hueco() : null))
  // Prueba «Face ID: dos caras» (bandera del mismo nombre, solo administradores): se puede subir además
  // la foto de otra persona. El InstantID de siempre solo sabe poner una cara; la segunda la usa el
  // recuadro «InstantID · dos caras» (el mismo InstantID con un cambio para dos personas, en un Space
  // aparte). Los demás recuadros no la reciben.
  let uploadedFace2 = $state(null)
  let dosCaras = $derived(esAdmin && avisos.faceid_dos_caras === true)
  let conSegunda = $derived(dosCaras && uploadedFace2 !== null)
  // Si la generación en curso pidió el InstantID de dos caras (false si la segunda cara se subió después
  // de darle a crear: esa vuelta ya no lo va a pedir).
  let duoEnCurso = $state(false)
  // El recuadro del InstantID de dos caras sale con la bandera; mientras no se suba la segunda cara dice
  // qué le falta.
  let tarjetaDuo = $derived(
    faceComparaDuo ??
      (dosCaras
        ? conSegunda
          ? { ...hueco(), ...(duoEnCurso ? {} : { estado: 'vacio' }) }
          : { ...hueco(), estado: 'falta', error: 'Sube la segunda cara para que aquí salgan las dos personas.' }
        : null)
  )
  let recuadrosFaceid = $derived(1 + [tarjetaDuo, tarjetaPulid, tarjetaFlux2, tarjetaKlein, tarjetaPro, tarjetaRealvis].filter(Boolean).length + tarjetasLab.length)
  // Los modelos y cuántas casillas hay se vuelven a leer al regresar a la página, por si se cambiaron en
  // /admin o se suspendió alguna.
  let hayLab = $derived(casillasLab > 0)
  $effect(() => {
    if (activeTab !== 'newTab' || !esAdmin || avisos.faceid_lab !== true || !hayLab) return
    let vigente = true
    const leer = () =>
      getJSON('/admin/laboratorio')
        .then((r) => {
          if (!vigente || !Array.isArray(r?.casillas)) return
          modelosLab = r.casillas.map((c) => (c.cargado ?? c.pedido)?.modelo ?? null)
          casillasLab = r.casillas.length
        })
        .catch(() => {})
    const alVolver = () => { if (document.visibilityState === 'visible') leer() }
    leer()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      vigente = false
      document.removeEventListener('visibilitychange', alVolver)
    }
  })
  // Cuál se ve en grande: null, 'klein', 'pro', 'pulid', 'flux2-faceid', 'realvis', 'duo' o 'lab1', 'lab2'…
  let ampliadaComparada = $state(null)
  let urlAmpliada = $derived(
    ({
      klein: comparacion,
      pro: comparacionPro,
      famoso: famosoImagen,
      pulid: faceComparaPulid,
      'flux2-faceid': faceComparaFlux2,
      'klein-faceid': faceComparaKlein,
      'pro-faceid': faceComparaPro,
      realvis: faceComparaRealvis,
      duo: faceComparaDuo,
      ...Object.fromEntries(faceComparaLab.map((c, i) => [`lab${i + 1}`, c]))
    })[ampliadaComparada]?.url ?? null
  )

  let name = 'Svelte Moibe'
  let textContent = $state('')
  let textareaElement = $state(null) // Referencia al textarea del DOM
  let generatedImage = $state(null)
  let isLoading = $state(false)
  // La imagen ya llegó (la galaxia se fue) pero aún se anotan créditos, cuota y bitácora: el botón
  // espera a que eso acabe para no empezar otra generación encima.
  let anotando = $state(false)
  // El fondo animado hace de indicador de carga (remolino de cristales y destello al llegar la
  // imagen); si no se está animando, se usa la barra de progreso.
  let fondo = $state()
  let fondoAnimado = $state(false)
  // Mientras se genera, en lugar del botón gira un vórtice de partículas sobre este elemento.
  let anclaVortice = $state()
  let error = $state(null)
  // Si el error de la generación se arregla con volver a intentar: entonces sale el botón «Reintentar».
  let errorReintentable = $state(false)
  let progress = $state(0)
  let progressInterval = null
  let seedInput = $state('182')
  let randomizeSeed = $state(false)
  let lastSeed = $state(null)
  let showFullImage = $state(false)
  let showFullFaceIDImage = $state(false)
  let showLoginPrompt = $state(false)
  // El texto de la invitación a entrar con Google; null = el de siempre (login.prompt).
  let textoLogin = $state(null)
  // Imágenes gratis sin cuenta (src/lib/server/gratis.ts): lo que el servidor dice que le queda a
  // quien no ha entrado con Google, { activo, porVisitante, usadas, quedan, motivo }. null = aún no se sabe.
  let gratis = $state(null)
  // La invitación fija a entrar con Google no sale al gastar la última imagen gratis, sino cuando
  // intenta crear otra y ya no le quedan.
  let intentoSinGratis = $state(false)
  let avisoSinGratis = $state(null)

  // Quiso crear y ya no le quedan gratis: sale la invitación junto al botón, y se trae a la vista.
  function invitarSinGratis() {
    intentoSinGratis = true
  }
  $effect(() => {
    avisoSinGratis?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })
  // Sin cuenta, lo que pasa entre pulsar «Crear» y empezar a generar (preparando): la verificación
  // anti-robots antes de la primera imagen gratis (src/lib/reto.js), abrir la sesión anónima y avisarle
  // al servidor. Todo corre sin avisar: la página ya se ve como si estuviera generando. Solo si
  // Cloudflare pide marcar su casilla (pideCasilla) aparece el recuadro donde Turnstile la pone, que
  // existe mientras el widget trabaja (verificando).
  let preparando = $state(false)
  // Ya se pulsó «Crear» y no hay casilla que marcar: la página se ve generando (galaxia) desde ya.
  let arrancando = $derived(preparando && !pideCasilla)
  let verificando = $state(false)
  let pideCasilla = $state(false)
  let cajaReto = $state(null)
  let showToast = $state(false)
  let toastMessage = $state($t('toasts.creatingImage'))
  let showToastClassification = $state(false)
  let toastClassification = $state('')
  
  // Enter en el prompt hace lo mismo que el botón de crear (el prompt no lleva saltos de línea).
  // No cuenta el Enter que confirma una composición de teclado (acentos, IME) ni mientras se genera.
  function handleTextareaKeydown(event) {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.isComposing || event.repeat || isLoading || anotando || preparando) return
      if (activeTab === 'generate') generateImage()
      else handleFaceIDGeneration()
    }
  }
  let showToastEstilos = $state(false)
  let toastEstilos = $state('')
  let showToastCaravaggio = $state(false)
  let toastCaravaggio = $state('')
  let estadoCaravaggio = 'sin estilo agregado' // Rastrear si se agregó Caravaggio
  // Para el aviso junto a la imagen (solo administradores): { resultado, tarde, estilos }, donde resultado es
  // 'toco' | 'no_toco' (el sorteo) | 'traia' (el prompt ya tenía estilo) | 'famoso' (pide a uno) | 'fallo' y
  // 'sin_clasificar' (no se pudo revisar si traía estilo, o si pide a un famoso); null = aún no se sabe.
  let estiloAutomatico = $state(null)
  let caravaggioEnImagen = $state(false) // si el prompt con que se pidió la imagen lo llevaba
  const enLista = new Intl.ListFormat('es')
  const TURNOS = enLista.format(ESTILOS_INSTANTID.map((e) => e.nombre)) // «manga, óleo y anime»
  let lastClassification = null // Almacenar clasificación para usar en registro de API
  let lastEstilos = [] // Almacenar estilos detectados para usar en registro
  // Número de la imagen en curso: lo que el clasificador o el detector de estilos contesten de una
  // imagen anterior ya no se guarda como si fuera de esta.
  let analisisEnCurso = 0
  let originalPrompt = '' // Almacenar prompt original sin modificaciones
  let showRating = $state(false) // Mostrar componente de calificación
  // Apagados por ahora (2026-12-04), quizá vuelvan: la calificación con estrellas y el recuadro
  // del consejo que salían al terminar una imagen. Para regresar cualquiera: true.
  const PEDIR_CALIFICACION = false
  const MOSTRAR_CONSEJO = false
  let showAdvice = $state(false) // Mostrar recuadro de consejos
  let userRating = $state(0) // Calificación del usuario (1-5)
  let hoveredRating = $state(0) // Estrella que está siendo hoveada
  let lastId = $state(null) // Almacenar ID de registro para guardar calificación después
  let currentAdvice = $state('') // Consejo aleatorio
  let fieldsCleaned = $state(false) // Flag para asegurar que se ejecuta solo una vez
  let showActionCallModal = $state(false) // Mostrar modal de action_call
  let showWelcomeModal = $state(false) // Mostrar modal de bienvenida
  let modalPrice = $state(null) // Precio dinámico según país para la modal
  let loadingPayment = $state(false) // Mostrar spinner de carga en el botón de comprar
  let activeTab = $state('generate') // 'generate' o 'newTab'
  let uploadedImage = $state(null) // Imagen facial cargada por el usuario
  let uploadedPoseImage = $state(null) // Imagen de pose cargada por el usuario
  let faceIDGeneratedImage = $state(null) // Imagen generada con Face ID

  // La guía de los íconos de la imagen (verla en grande, descargarla) sale la primera vez que alguien los ve.
  // Se recuerda en el navegador con el último «OK»: a quien se va antes le vuelve a salir.
  const GUIA_VISTA = 'guiaIconosVista'
  let guiaPendiente = $state(localStorage.getItem(GUIA_VISTA) !== '1')
  let iconosImagen = $state(null) // el elemento con los dos íconos de la imagen que está en pantalla
  // Con otra ventana abierta, la guía espera a que se cierre.
  const hayVentana = $derived((showWelcomeModal && avisos.bienvenida) || showLoginPrompt || showActionCallModal || showFullImage || showFullFaceIDImage || ampliadaComparada !== null)
  function terminarGuia() {
    guiaPendiente = false
    localStorage.setItem(GUIA_VISTA, '1')
  }




  // Mostrar modal de bienvenida apenas carga la página
  let welcomeShownInSession = $state(false)

  async function handleGoogleLoginFromWelcome() {
    try {
      await entrarConGoogle()
      showWelcomeModal = false
      sessionStorage.setItem('welcomeShown', 'true')
    } catch (err) {
      console.error('Error al autenticarse:', err)
    }
  }

  // El botón de entrar del aviso de imágenes gratis (cerrar la ventana de Google no es un error).
  function entrarDesdeAviso() {
    entrarConGoogle().catch((err) => console.warn('No se entró con Google:', err?.code || err))
  }

  // Sin cuenta: cierra la bienvenida y deja escribir el prompt (la sesión anónima se abre al crear).
  function probarSinCuenta() {
    showWelcomeModal = false
    sessionStorage.setItem('welcomeShown', 'true')
    textareaElement?.focus()
  }

  async function consultarGratis() {
    try {
      gratis = await getJSONPublico('/gratis')
      // Si le va a tocar la verificación anti-robots, el widget se va cargando desde ahora.
      if (gratis?.reto) cargarReto().catch(() => {})
    } catch (err) {
      console.warn('⚠️ No se pudo saber cuántas imágenes gratis quedan:', err?.message || err)
    }
  }

  // Invita a entrar con Google: con el texto de un caso (se acabaron las gratis, etc.) o con el de siempre.
  function pedirCuenta(caso = null) {
    textoLogin = caso ? $t(`errores.${caso}`, { values: { n: gratis?.porVisitante ?? 3 } }) : null
    showLoginPrompt = true
  }

  const casoGratis = (motivo) => (motivo === 'gratis_agotado' ? 'gratisAgotado' : 'gratisHoy')

  // La verificación anti-robots: el widget entrega un token (casi siempre sin que la persona haga nada).
  async function tokenDelReto(siteKey) {
    verificando = true
    pideCasilla = false
    try {
      await tick() // que exista el recuadro donde se dibuja
      return await pedirToken(siteKey, cajaReto, {
        idioma: $locale || 'auto',
        alPedirCasilla: () => { pideCasilla = true }
      })
    } finally {
      verificando = false
      pideCasilla = false
    }
  }

  // Antes de generar sin cuenta: si ya no le quedan, la invitación en vez de gastar el intento; si le
  // quedan, pasa la verificación anti-robots (si le toca) y, si aún no tiene sesión, se le abre una
  // anónima. Quien decide de verdad es el servidor: si no se pudo preguntar, se intenta igual.
  async function prepararGratis() {
    if (!gratis) await consultarGratis()
    if (gratis && !gratis.activo) {
      pedirCuenta()
      return false
    }
    if (gratis && gratis.quedan <= 0) {
      invitarSinGratis()
      return false
    }
    // El token se pide antes de abrir la sesión: quien no pasa no deja una cuenta anónima en Firebase.
    let token = null
    if (gratis?.reto) {
      token = await tokenDelReto(gratis.reto.siteKey)
      if (!token) {
        pedirCuenta('reto')
        return false
      }
    }
    if (!auth.currentUser) {
      try {
        await signInAnonymously(auth)
      } catch (err) {
        console.error('❌ No se pudo abrir la sesión sin cuenta:', err)
        pedirCuenta()
        return false
      }
    }
    if (token) {
      try {
        await postJSON('/gratis/reto', { token })
        gratis = { ...gratis, reto: null }
      } catch (err) {
        if (err?.motivo === 'reto') {
          pedirCuenta('reto')
          return false
        }
        // Otra falla (red, servidor): se sigue, y si de verdad faltaba, lo dirá el servidor al generar.
        console.warn('⚠️ No se pudo entregar la verificación anti-robots:', err?.message || err)
      }
    }
    return true
  }

  let showLanguageToast = $state(false) // Mostrar toast de idioma seleccionado
  let languageToastMessage = $state('') // Mensaje del toast de idioma
  let userLanguageSet = $state(false) // Rastrear si ya se estableció el idioma del usuario
  
  const isDev = import.meta.env.DEV

  // El logo lleva al dominio raíz desde el que se sirve la app (desde el 2026-12-05 la app vive en
  // splashmix.ink, así que lleva a la misma app; desde un subdominio llevaría al raíz), sin fijarlo en el código.
  const siteDomain = window.location.hostname.match(/^[a-z0-9-]+\.([a-z0-9-]+\.[a-z]{2,})$/i)?.[1] || 'splashmix.ink'

  // Wrapper para console.log que respeta las banderas de Firestore (VERBOSE_PROD/VERBOSE_DEV)
  const originalConsoleLog = console.log
  const originalConsoleWarn = console.warn
  const originalConsoleError = console.error

  // En producción, deshabilitar logs INMEDIATAMENTE (antes de que cualquier código logee)
  // Solo se rehabilitarán si Firestore dice verbose-prod=true
  if (!isDev) {
    console.log = () => {}
    console.warn = () => {}
  }


  async function detectUserLanguage() {
    try {
      const userDocRef = await getUserDocRefByUid($user.uid)
      if (userDocRef) {
        const userDocSnap = await getDoc(userDocRef)
        if (userDocSnap.exists()) {
          const userData = userDocSnap.data()
          const country = userData.country_header || userData.country_ip
          if (country) {
            // Quien ya eligió su idioma en el menú lo conserva: el país de la cuenta no se lo cambia.
            if (idiomaElegidoAMano()) {
              userLanguageSet = true
              return
            }
            const detectedLanguage = getLanguageByCountry(country)
            elegirIdioma(detectedLanguage)

            const langName = idiomaDe(detectedLanguage)?.nombre ?? detectedLanguage
            avisarIdioma(`🌍 Idioma: ${langName} (${country})`)
            
            console.log(`🌍 Idioma detectado: ${detectedLanguage} (País: ${country})`)
          }
        }
      }
      userLanguageSet = true
    } catch (error) {
      console.warn('⚠️ Error detectando idioma:', error)
      userLanguageSet = true
    }
  }

  // El aviso del idioma sale solo si está encendido; si los avisos aún no llegan de Firestore se
  // espera un momento a saberlo, para no mostrarlo justo cuando está apagado.
  async function avisarIdioma(mensaje) {
    await Promise.race([avisosListos, new Promise((listo) => setTimeout(listo, 2000))])
    if (!avisos.idioma) return
    languageToastMessage = mensaje
    showLanguageToast = true
    setTimeout(() => { showLanguageToast = false }, 3000)
  }

  // Close fullscreen modal via keyboard for accessibility
  function handleKeydown(event) {
    if (event.key === 'Escape') {
      if (showFullImage) {
        showFullImage = false
      } else if (ampliadaComparada) {
        ampliadaComparada = null
      } else if (showFullFaceIDImage) {
        showFullFaceIDImage = false
      } else if (showActionCallModal && !loadingPayment) {
        cerrarCompra()
      }
    }
  }

  // Modal de compra: cerrarlo cuenta como cancelar (se anota en segundo plano).
  function cerrarCompra() {
    showActionCallModal = false
    marcarCancelBuy($user.uid)
    momento('cancel_buy', { precio: precioDe(modalPrice) })
  }

  const formatoMonto = (monto) => new Intl.NumberFormat($locale || 'es').format(monto)

  function enfocar(nodo) {
    nodo.focus()
  }

  if (!isDev) {
    // En producción, también usar seed 182 por defecto
    seedInput = '182'
    randomizeSeed = false
  }

  // Detectar GA Client al cargar la app (con o sin usuario logueado)
  const gaClient = window.gaGlobal?.vid || null
  if (gaClient) {
    console.log('📊 GA Client detectado:', gaClient)
  } else {
    console.warn('⚠️ GA Client NO detectado')
  }
  
  // Mostrar último request a Kraken si existe en sessionStorage
  const lastKrakenRequest = sessionStorage.getItem('lastKrakenRequest')
  if (lastKrakenRequest) {
    try {
      const request = JSON.parse(lastKrakenRequest)
      console.log('📋 ═════════════════════════════════════════════════════')
      console.log('📋 ÚLTIMO REQUEST ENVIADO A STRIPE KRAKEN')
      console.log('📋 ═════════════════════════════════════════════════════')
      console.log(request)
      console.log('📋 ═════════════════════════════════════════════════════')
      console.log('💡 Puedes copiar el objeto anterior desde la consola')
      // Limpiar después de mostrar
      sessionStorage.removeItem('lastKrakenRequest')
    } catch (e) {
      console.warn('⚠️ Error leyendo lastKrakenRequest:', e)
    }
  }
  

  function parseSeed(value) {
    if (value === '' || value === null || value === undefined) return null
    const parsed = Number(value)
    if (Number.isInteger(parsed) && parsed >= 0) {
      return parsed
    }
    return null
  }

  function downloadImage() {
    if (!generatedImage) return
    
    // Obtener la imagen como blob y descargar
    fetch(generatedImage)
      .then(res => res.blob())
      .then(blob => {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `splashmix-${Date.now()}.png`
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        console.log('⬇️ Imagen descargada')
      })
      .catch(err => {
        console.error('❌ Error descargando imagen:', err)
      })
  }

  function downloadFaceIDImage() {
    if (!faceIDGeneratedImage) return
    
    // Obtener la imagen como blob y descargar
    fetch(faceIDGeneratedImage)
      .then(res => res.blob())
      .then(blob => {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `splashmix-faceid-${Date.now()}.png`
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
        console.log('⬇️ Imagen Face ID descargada')
      })
      .catch(err => {
        console.error('❌ Error descargando imagen Face ID:', err)
      })
  }

  async function irAComprar() {
    if (!$user) {
      console.warn('⚠️ Usuario no autenticado')
      pedirCuenta()
      return
    }

    console.log('🛒 Iniciando compra para usuario:', $user.uid)
    
    // Mostrar spinner inmediatamente
    loadingPayment = true
    
    // Registrar click en background
    marcarClickBuy($user.uid)
    momento('click_buy', { precio: precioDe(modalPrice) })
    
    try {
      const paymentLink = await crearSesionPago($user.uid)
      
      if (paymentLink) {
        console.log('🔗 Redirigiendo a:', paymentLink)
        // El spinner sigue girando mientras se redirige, no detener el loading
        window.location.href = paymentLink
      } else {
        console.error('❌ No se pudo obtener el link de pago')
        loadingPayment = false
        toastMessage = $t('toasts.paymentError')
        showToast = true
        setTimeout(() => { showToast = false }, 3000)
      }
    } catch (error) {
      loadingPayment = false
      console.error('❌ Error en irAComprar:', error)
      toastMessage = $t('toasts.paymentError')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
    }
  }

  function handleImageUpload(event) {
    const file = event.target.files[0]
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader()
      reader.onload = (e) => {
        uploadedImage = e.target.result
      }
      reader.readAsDataURL(file)
    } else {
      toastMessage = $t('toasts.invalidImage')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
    }
  }

  // Prueba «Face ID: dos caras»: la foto de la otra persona.
  function handleFace2Upload(event) {
    const file = event.target.files[0]
    // Para poder elegir otra vez la misma foto después de quitarla.
    event.target.value = ''
    if (!file) return
    if (file.type.startsWith('image/')) {
      const reader = new FileReader()
      reader.onload = (e) => {
        uploadedFace2 = e.target.result
      }
      reader.readAsDataURL(file)
    } else {
      toastMessage = $t('toasts.invalidImage')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
    }
  }

  // Achica una foto antes de subirla (lado mayor de `lado` px, en JPEG). La segunda cara viaja junto
  // con las otras dos fotos, y entre las tres no deben pasar de lo que acepta el servidor (25 MB). Si
  // el navegador no puede achicarla, o ya era más ligera, va tal cual.
  async function achicarFoto(foto, lado = 1536) {
    try {
      const mapa = await createImageBitmap(foto)
      const escala = Math.min(1, lado / Math.max(mapa.width, mapa.height))
      const lienzo = document.createElement('canvas')
      lienzo.width = Math.max(1, Math.round(mapa.width * escala))
      lienzo.height = Math.max(1, Math.round(mapa.height * escala))
      const pincel = lienzo.getContext('2d')
      // Sin fondo, lo transparente de un PNG saldría negro en el JPEG.
      pincel.fillStyle = '#fff'
      pincel.fillRect(0, 0, lienzo.width, lienzo.height)
      pincel.drawImage(mapa, 0, 0, lienzo.width, lienzo.height)
      mapa.close()
      const chica = await new Promise((listo) => lienzo.toBlob(listo, 'image/jpeg', 0.92))
      return chica && chica.size < foto.size ? chica : foto
    } catch {
      return foto
    }
  }

  function handlePoseImageUpload(event) {
    const file = event.target.files[0]
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader()
      reader.onload = (e) => {
        uploadedPoseImage = e.target.result
      }
      reader.readAsDataURL(file)
    } else {
      toastMessage = $t('toasts.invalidImage')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
    }
  }

  // Función para verificar si el Space está accesible
  async function verificarSpaceAccesible(spaceUrl) {
    try {
      console.log('🔍 Verificando accesibilidad del Space:', spaceUrl)
      
      // 1. Verificar que la URL base responde
      const baseResponse = await fetch(spaceUrl, { method: 'GET' })
      console.log('✅ Space base URL responde:', baseResponse.status)
      
      // 2. Intentar obtener info del Space (endpoint estándar de Gradio)
      try {
        const infoResponse = await fetch(`${spaceUrl}/info`, { method: 'GET' })
        if (infoResponse.ok) {
          const info = await infoResponse.json()
          console.log('📋 Info del Space:', info)
          console.log('📋 Endpoints disponibles:', info.named_endpoints || 'No listados')
          return { ok: true, info: info }
        }
      } catch (infoError) {
        console.warn('⚠️ No se pudo obtener /info del Space')
      }
      
      return { ok: true, info: null }
    } catch (error) {
      console.error('❌ Space NO accesible:', error.message)
      return { ok: false, error: error.message }
    }
  }

  // El avance que se enseña al generar (porcentaje en la galaxia, o la barra): no se sabe cuánto
  // falta de verdad, así que sube con el tiempo, aprisa al principio y cada vez más despacio, sin
  // pasar de 99 hasta que llega la imagen (ahí salta a 100). `escala`: los segundos en que va en 63 %.
  function empezarAvance(escala) {
    progress = 0
    const inicio = Date.now()
    clearInterval(progressInterval)
    progressInterval = setInterval(() => {
      const segundos = (Date.now() - inicio) / 1000
      progress = Math.max(progress, Math.min(99, 1 + 98 * (1 - Math.exp(-segundos / escala))))
    }, 100)
  }

  // Con cuenta: si ya le toca la oferta de compra (action_call), se le enseña en vez de generar.
  // A quien ya compró el acceso de por vida (lifetime) nunca le toca, aunque haya quedado marcado.
  async function leTocaOferta() {
    try {
      const userDocRef = await getUserDocRefByUid($user.uid)
      if (!userDocRef) return false
      const userDocSnap = await getDoc(userDocRef)
      if (!userDocSnap.exists()) return false
      const datos = userDocSnap.data()
      return datos.action_call === true && datos.lifetime !== true
    } catch (err) {
      console.warn('⚠️ Error verificando action_call:', err)
      return false
    }
  }

  async function handleFaceIDGeneration() {
    // Validar que haya imagen de cara cargada
    if (!uploadedImage) {
      toastMessage = $t('toasts.faceImageRequired')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
      return
    }

    // Validar que haya imagen de pose cargada
    if (!uploadedPoseImage) {
      toastMessage = $t('toasts.poseImageRequired')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
      return
    }

    // Validar que haya texto de prompt
    if (!textContent.trim()) {
      toastMessage = $t('toasts.promptRequired')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)
      return
    }

    // Validar que el usuario esté logueado (FaceID no entra en las imágenes gratis sin cuenta)
    if (!$user) {
      pedirCuenta('cuenta')
      return
    }

    // La galaxia sale desde el clic; InstantID tarda más que una imagen normal, así que su avance
    // va más despacio.
    empezarAvance(20)
    isLoading = true
    error = null
    // Con sus banderas prendidas, un administrador ve además la misma imagen con PuLID y con FLUX.2.
    const compararPulid = esAdmin && avisos.faceid_pulid === true
    const compararFlux2 = esAdmin && avisos.faceid_flux2 === true
    const compararKlein = esAdmin && avisos.faceid_klein_2k === true
    const compararPro = esAdmin && avisos.faceid_flux3_pro === true
    const compararRealvis = esAdmin && avisos.faceid_realvis === true
    const compararLab = esAdmin && avisos.faceid_lab === true && casillasLab > 0
    // El InstantID de dos caras, si se subió la segunda (la foto que había al darle a crear).
    const compararDuo = conSegunda
    const segundaFoto = compararDuo ? uploadedFace2 : null
    // Los InstantID de la comparación usan la misma semilla que la imagen principal: así lo único
    // distinto entre ellos es el modelo base (o, en el de dos caras, la segunda persona).
    const semilla = compararRealvis || compararLab || compararDuo ? String(Math.floor(Math.random() * 2147483647)) : null
    faceComparaPulid = null
    faceComparaFlux2 = null
    faceComparaKlein = null
    faceComparaPro = null
    faceComparaRealvis = null
    faceComparaDuo = null
    duoEnCurso = compararDuo
    faceComparaLab = []
    segundosInstantid = null
    estiloFaceid = null
    ampliadaComparada = null

    try {
      // Como en «Imagen»: si ya le toca la oferta de compra, se le enseña en vez de generar.
      if (await leTocaOferta()) {
        showActionCallModal = true
        return
      }
      faceIDGeneratedImage = null
      estadoFaceid = 'generando'
      errorFaceid = null

      console.log('🎭 Iniciando generación Face ID...')
      console.log('📝 Prompt:', textContent.trim())

      // Convertir las imágenes base64 a Blobs para subirlas
      const faceResponse = await fetch(uploadedImage);
      const faceBlob = await faceResponse.blob();
      
      const poseResponse = await fetch(uploadedPoseImage);
      const poseBlob = await poseResponse.blob();

      if (!faceBlob || faceBlob.size === 0) {
        throw new Error('No se pudo crear el blob de la imagen facial.')
      }
      if (!poseBlob || poseBlob.size === 0) {
        throw new Error('No se pudo crear el blob de la imagen de pose.')
      }
      console.log(`✅ Blob facial creado: ${faceBlob.size} bytes (${faceBlob.type})`)
      console.log(`✅ Blob de pose creado: ${poseBlob.size} bytes (${poseBlob.type})`)

      // Prueba «Face ID: dos caras»: la segunda cara solo va al recuadro «InstantID · dos caras».
      let face2Blob = null
      if (compararDuo) {
        const segunda = await (await fetch(segundaFoto)).blob()
        if (segunda.size) face2Blob = await achicarFoto(segunda)
        // Sin ella no se va a pedir: que su recuadro no se quede esperando.
        if (!face2Blob) duoEnCurso = false
      }

      // Los FLUX.3 no toman el encuadre de la foto de pose por su cuenta: se les dice su proporción.
      let proporcionPose = null
      if (compararKlein || compararPro) {
        try {
          const medida = await createImageBitmap(poseBlob)
          proporcionPose = medida.width / medida.height
          medida.close()
        } catch {}
      }

      // El servidor sube las imágenes al Space de InstantID con la cuenta de Hugging Face a la que le
      // alcance la cuota; aquí solo se le sugiere por cuál empezar.
      const sugerida = await cuentaSugerida()
      // El mismo estilo para todos los InstantID de esta vez: si no, no se podrían comparar.
      const estilo = estiloInstantid(avisos.instantid_estilo)
      estiloFaceid = estilo
      const formData = new FormData()
      formData.append("cara", faceBlob, "face.png")
      formData.append("pose", poseBlob, "pose.png")
      formData.append("prompt", textContent.trim())
      formData.append("proveedor", sugerida)
      if (semilla) formData.append("seed", semilla)
      if (estilo?.id) formData.append("estilo", estilo.id)

      // La principal sale primero: el navegador solo manda 6 peticiones a la vez y, si no, se queda
      // formada detrás de las de la comparación.
      const inicioInstantid = Date.now()
      const principal = postForm("/faceid", formData)

      // Las de la comparación salen a la par.
      if (compararDuo && face2Blob) lanzarFaceidComparada('duo', faceBlob, poseBlob, textContent.trim(), sugerida, { seed: semilla, estilo: estilo?.id, cara2: face2Blob })
      if (compararPro) lanzarFaceidComparada('pro', faceBlob, poseBlob, textContent.trim(), sugerida, { proporcion: proporcionPose })
      if (compararPulid) lanzarFaceidComparada('pulid', faceBlob, poseBlob, textContent.trim(), sugerida)
      if (compararFlux2) lanzarFaceidComparada('flux2', faceBlob, poseBlob, textContent.trim(), sugerida)
      if (compararKlein) lanzarFaceidComparada('klein', faceBlob, poseBlob, textContent.trim(), sugerida, { proporcion: proporcionPose })
      if (compararRealvis) lanzarFaceidComparada('realvis', faceBlob, poseBlob, textContent.trim(), sugerida, { seed: semilla, estilo: estilo?.id })
      if (compararLab) {
        for (let casilla = 1; casilla <= casillasLab; casilla++) {
          lanzarFaceidComparada('lab', faceBlob, poseBlob, textContent.trim(), sugerida, { seed: semilla, estilo: estilo?.id, casilla })
        }
      }
      const result = await principal
      segundosInstantid = result?.segundos ?? (Date.now() - inicioInstantid) / 1000
      const imageUrl = result?.url || null
      if (!imageUrl) {
        throw new Error("No se obtuvo URL de imagen del Space")
      }
      await descontarCuota(result.proveedor)

      // Mostrar imagen generada
      progress = 100
      faceIDGeneratedImage = imageUrl
      estadoFaceid = 'lista'
      if (estilo?.id) pasarTurno(estilo.id)
      medir('faceid_creada')
      fondo?.zaz()
      terminarGalaxia()
      console.log('✅ Imagen Face ID generada:', imageUrl)

      toastMessage = $t('toasts.faceIdGenerated')
      showToast = true
      setTimeout(() => { showToast = false }, 3000)

      // Actualizar contadores del usuario
      await restarCredito($user)
      await incrementarUsos($user)
      await actualizarRitmo($user)
      await actualizarEstahora($user.uid)
      await evaluarActionCall($user.uid)

    } catch (error) {
      console.error('❌ Error generando Face ID:', error)
      estadoFaceid = 'error'
      toastMessage = $t(`errores.${casoDeError(error)}`)
      errorFaceid = toastMessage
      if (casoDeError(error) === 'sesion') pedirCuenta()
      showToast = true
      setTimeout(() => { showToast = false }, 5000)
    } finally {
      clearInterval(progressInterval)
      isLoading = false
      anotando = false
      progress = 0
    }
  }

  // La imagen de FLUX.3 para comparar. Va por su lado: si falla, solo su recuadro lo dice y la de
  // FLUX.2 sigue igual. Si mientras tanto empezó otra generación, su resultado ya no se muestra.
  // Una imagen de la comparación: `llamada` la pide, `leer`/`poner` son su estado (comparacion o
  // comparacionPro). Si mientras tanto empezó otra generación, su resultado ya no se muestra.
  let vueltaComparadas = 0
  function lanzarComparada(nombre, llamada, modo, leer, poner) {
    const vuelta = ++vueltaComparadas
    poner({ vuelta, modo, estado: 'generando', url: null, segundos: null, prompt: null, error: null })
    // Los segundos son los que midió el servidor, si los manda: los de aquí incluyen lo que la petición
    // esperó su turno en el navegador.
    const inicio = Date.now()
    const vigente = () => leer()?.vuelta === vuelta
    llamada()
      .then((r) => {
        if (!r?.url) throw new Error('No llegó la imagen')
        if (!vigente()) return
        poner({ vuelta, modo, estado: 'lista', url: r.url, prompt: r.prompt ?? null, modelo: r.modelo ?? null, error: null, segundos: r.segundos ?? (Date.now() - inicio) / 1000 })
      })
      .catch((err) => {
        console.warn(`⚠️ ${nombre} no generó:`, err?.message)
        if (!vigente()) return
        // Las del laboratorio traen del servidor un motivo ya escrito (suspendida, el Space se está reiniciando…).
        const texto =
          err?.motivo === 'sin_fal' ? 'Falta la llave FAL_KEY en el .env del servidor.'
          // Los dos avisos propios del InstantID de dos caras.
          : err?.motivo === 'sin_cara2' ? 'No encontramos una cara en la foto de la segunda cara. Sube una donde se vea de frente y con buena luz.'
          : err?.motivo === 'pose_sin_dos' ? 'En la foto de pose no se ven dos caras. Para dos personas hace falta una foto de pose donde salgan las dos, con la cara visible.'
          : (err?.motivo === 'lab' || err?.motivo === 'famoso') && err?.message ? err.message
          : $t(`errores.${casoDeError(err)}`)
        // Esas no llegaron a generar: no hay segundos que decir.
        poner({ vuelta, modo, estado: 'error', url: null, prompt: null, error: texto, segundos: err?.motivo === 'lab' || err?.motivo === 'famoso' ? null : (Date.now() - inicio) / 1000 })
      })
  }

  function lanzarFlux3(pedido) {
    lanzarComparada('FLUX.3 Klein', () => generarImagenFlux3(pedido), pedido.modo, () => comparacion, (v) => (comparacion = v))
  }

  function lanzarFlux3Pro(pedido) {
    lanzarComparada('FLUX.3 Image', () => generarImagenFlux3Pro(pedido), pedido.modo, () => comparacionPro, (v) => (comparacionPro = v))
  }

  // Cuánto espera FLUX.2 al prompt sin el nombre del famoso: el clasificador, la foto (la primera vez que
  // famouset busca a alguien tarda unos 10 s) y la descripción. Con dos espera más, porque famouset los busca uno
  // tras otro. Si no llega, va con los nombres.
  const ESPERA_SIN_NOMBRE_MS = 25000
  const ESPERA_SEGUNDO_FAMOSO_MS = 15000

  // Cuánto espera la imagen, desde que se pica «Crear», a saber si lleva Caravaggio. Lo normal son uno o dos
  // segundos; si no se sabe a tiempo, se crea sin él.
  const ESPERA_ESTILO_MS = 8000

  // Prueba «Famosos con Face ID»: con lo que dijo el clasificador (`cls`) de la imagen en curso, pide la del
  // famoso en cuanto sale la de FLUX.2. `modo`: 'escena' (copia la composición de esa imagen) o 'foto' (la
  // pose de su foto). `escena`: promesa con { url, sinNombre } de la imagen de FLUX.2; sin url, no salió, y sin
  // `sinNombre` ni siquiera se le pidió.
  // Con `quitarNombre`, antes pide el prompt con una descripción del famoso en lugar de su nombre, y lo
  // regresa para que FLUX.2 lo use también. null = FLUX.2 va con el prompt de siempre.
  // Con dos famosos la hace el InstantID de dos caras, y siempre con la escena: ninguna foto los trae juntos. Con
  // más de dos, el servidor se queda con las dos primeras personas y quita a las demás del prompt.
  async function lanzarFamoso(cls, { modo, quitarNombre, prompt, escena }) {
    if (!cls.labels.includes('specific_character') || cls.characters.length === 0) return null
    const nombres = cls.characters
    const nota = cls.labels.includes('explicit') ? 'Con contenido explícito no se usa la cara de un famoso.' : null
    const estilo = estiloInstantid(avisos.instantid_estilo)
    famoso = { nombres, nota, prompt: null, aviso: null, fichas: null, sinEscena: false, estilo }
    if (nota) return null
    const turno = analisisEnCurso
    const vigente = () => turno === analisisEnCurso
    const preparado = quitarNombre ? await quitarNombresFamosos({ prompt, nombres }) : {}
    if (!vigente()) return null
    if (preparado.nota) {
      famoso.nota = preparado.nota
      return null
    }
    // Los que ponen su cara: no van los que solo se mencionan, ni los que ya no cupieron.
    const salen = preparado.nombres ?? nombres
    famoso.nombres = salen
    famoso.aviso = preparado.aviso ?? null
    const quienes = enLista.format(salen)
    const dos = salen.length > 1
    const pedir = async (url, sinNombre) => {
      // Con `sinNombre` van los de siempre: con ellos guardó el servidor el prompt que preparó.
      const r = await generarFamoso({ prompt, nombres: sinNombre ? nombres : salen, sinNombre, estilo: estilo?.id, proveedor: await cuentaSugerida(), ...(modo === 'escena' || dos ? { escena: url } : {}) })
      if (r?.proveedor) descontarCuota(r.proveedor)
      if (vigente() && r?.famosos) {
        famoso.fichas = r.famosos
        famoso.sinEscena = modo === 'escena' && r.pose === 'foto'
      }
      // Solo cuenta la que se alcanza a ver: si ya se está creando otra imagen, esa lleva este mismo estilo.
      if (vigente() && r?.url && estilo?.id) pasarTurno(estilo.id)
      return r
    }
    escena.then(({ url, sinNombre }) => {
      if (!vigente()) return
      const conNombre = quitarNombre && sinNombre === false ? `No se ${dos ? 'pudieron quitar los nombres' : 'pudo quitar el nombre'} de ${quienes} del prompt (${preparado.falla ?? 'tardó demasiado'})` : null
      // Si FLUX.2 no dio imagen (por ejemplo, porque su filtro rechazó el prompt), la del famoso tampoco se hace.
      if (!url) {
        famoso.nota = `FLUX.2 no dio imagen, así que la de ${quienes} no se hizo.${conNombre ? ` ${conNombre}.` : ''}`
        return
      }
      if (conNombre) famoso.aviso = `${conNombre}, así que las imágenes salieron con ${dos ? 'ellos' : 'él'}.`
      lanzarComparada('Famoso', () => pedir(url, sinNombre), null, () => famosoImagen, (v) => (famosoImagen = v))
    })
    return preparado.prompt ?? null
  }

  const VECES_KLEIN = 3 // a 2K gasta alrededor de 3 imágenes normales (estimado con la fórmula de su Space)

  // Face ID: la misma petición con otro modelo ('pulid', 'flux2', 'realvis' o 'lab'), con las mismas
  // fotos y la misma cuenta sugerida. `extra`: la semilla y el estilo compartidos de los InstantID; para 'lab', la casilla (desde 1); para 'klein' y 'pro', la proporción de la pose;
  // para 'duo', `cara2`: la segunda cara de la prueba «Face ID: dos caras».
  function lanzarFaceidComparada(modelo, cara, pose, prompt, sugerida, extra = {}) {
    const llamada = () => {
      const datos = new FormData()
      datos.append('cara', cara, 'face.png')
      datos.append('pose', pose, 'pose.png')
      datos.append('prompt', prompt)
      datos.append('proveedor', sugerida)
      datos.append('modelo', modelo)
      if (extra.seed) datos.append('seed', extra.seed)
      if (extra.estilo) datos.append('estilo', extra.estilo)
      if (extra.casilla) datos.append('casilla', String(extra.casilla))
      if (extra.proporcion) datos.append('proporcion', String(extra.proporcion))
      if (extra.cara2) datos.append('cara2', extra.cara2, extra.cara2.type === 'image/png' ? 'face2.png' : 'face2.jpg')
      // Cada imagen de la comparación que sí sale descuenta del contador de la cuenta con que se hizo, como
      // la principal. La de FLUX.3 Image no trae cuenta: la paga fal.ai.
      return postForm('/faceid-comparar', datos).then((r) => {
        if (r?.proveedor) descontarCuota(r.proveedor, modelo === 'klein' ? VECES_KLEIN : 1)
        return r
      })
    }
    if (modelo === 'pulid') lanzarComparada('PuLID-FLUX', llamada, null, () => faceComparaPulid, (v) => (faceComparaPulid = v))
    else if (modelo === 'realvis') lanzarComparada('InstantID + RealVisXL', llamada, null, () => faceComparaRealvis, (v) => (faceComparaRealvis = v))
    else if (modelo === 'duo') lanzarComparada('InstantID · dos caras', llamada, null, () => faceComparaDuo, (v) => (faceComparaDuo = v))
    else if (modelo === 'lab') {
      const i = extra.casilla - 1
      lanzarComparada(`Laboratorio ${extra.casilla}`, llamada, null, () => faceComparaLab[i], (v) => (faceComparaLab[i] = v))
    }
    else if (modelo === 'pro') lanzarComparada('FLUX.3 Image (Face ID)', llamada, null, () => faceComparaPro, (v) => (faceComparaPro = v))
    else if (modelo === 'klein') lanzarComparada('FLUX.3 Klein (Face ID)', llamada, null, () => faceComparaKlein, (v) => (faceComparaKlein = v))
    else lanzarComparada('FLUX.2 (Face ID)', llamada, null, () => faceComparaFlux2, (v) => (faceComparaFlux2 = v))
  }

  // El título del recuadro de una casilla: con el modelo que dijo tener cargado (antes de generar, el que
  // dice /admin/laboratorio), sin el usuario del repo.
  const tituloLab = (c, i) => {
    const modelo = c.modelo ?? modelosLab[i]
    return `Lab ${i + 1}${modelo ? ` · InstantID + ${modelo.split('/').pop()}` : ''}`
  }

  function descargarComparada(url, nombre) {
    if (!url) return
    fetch(url)
      .then((res) => res.blob())
      .then((blob) => {
        const enlace = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = enlace
        link.download = `splashmix-${nombre}-${Date.now()}.${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(enlace)
      })
      .catch((err) => console.error(`❌ Error descargando la imagen de ${nombre}:`, err))
  }

  // Con la imagen ya en pantalla se va la galaxia; lo que falta (créditos, cuota, bitácora) sigue
  // detrás, con el botón bloqueado hasta que termine.
  function terminarGalaxia() {
    clearInterval(progressInterval)
    isLoading = false
    anotando = true
  }

  async function generateImage() {
    // Leer el valor directamente del textarea en el DOM
    if (textareaElement) {
      textContent = textareaElement.value
    }
    
    if (!textContent.trim()) {
      error = $t('messages.writeFirst')
      promptBloqueado = null
      errorReintentable = false
      return
    }
    
    // Sin cuenta de Google, la imagen sale de las gratis: no hay documento en Firestore (usos,
    // créditos, oferta de compra). Con cuenta, antes se revisa si le toca la oferta.
    const sinCuenta = !$user
    if (sinCuenta) {
      if (preparando) return
      // Desde aquí la página ya se ve generando; al terminar, sin pausa de por medio, o empieza de
      // verdad (isLoading) o regresa a como estaba (con la invitación a entrar a la vista).
      preparando = true
      let listo = false
      try {
        listo = await prepararGratis()
      } finally {
        preparando = false
      }
      if (!listo) return
    } else if (await leTocaOferta()) {
      showActionCallModal = true
      return
    }
    
    // Cerrar rating y consejos cuando se inicia una nueva generación
    showRating = false
    showAdvice = false
    showToast = avisos.analizando
    // La clasificación y los estilos los consulta el servidor intermedio; si falla, la generación sigue igual.
    const hasOpenAI = true
    if (hasOpenAI) {
      toastMessage = $t('toasts.analyzing')
    } else {
      toastMessage = $t('toasts.classifierUnavailable')
    }
    error = null
    errorReintentable = false
    empezarAvance(14)
    
    isLoading = true
    // La imagen anterior se va: queda solo el prompt, al centro, sobre el remolino.
    generatedImage = null
    showFullImage = false
    // Con la bandera prendida, un administrador ve además la misma imagen hecha con FLUX.3.
    // 'tal_cual' (los dos reciben el prompt sin reescribir) o 'reescrito' (cada Space lo enriquece).
    const modoComparar = avisos.comparar_flux3_klein === 'tal_cual' || avisos.comparar_flux3_klein === 'reescrito' ? avisos.comparar_flux3_klein : null
    const comparar = !sinCuenta && esAdmin && modoComparar !== null
    // La tercera, FLUX.3 Image por fal.ai (de pago), solo si además está prendida su bandera.
    const compararPro = comparar && avisos.comparar_flux3_image === true
    comparacion = null
    comparacionPro = null
    // Prueba «Famosos con Face ID»: 'escena' o 'foto', de dónde sale la pose; null = no aplica.
    const modoFamosos = !sinCuenta && esAdmin && ['escena', 'foto'].includes(avisos.famosos_faceid) ? avisos.famosos_faceid : null
    // Con la bandera «Famosos: quitar su nombre del prompt», FLUX.2 espera a saber si el prompt pide a un
    // famoso y, si es así, lo recibe sin su nombre.
    const quitarNombre = modoFamosos !== null && avisos.famosos_sin_nombre === true
    let darSinNombre, darEscena
    const promptSinNombre = new Promise((resolver) => (darSinNombre = resolver)) // ese prompt, o null si va el de siempre
    const escena = new Promise((resolver) => (darEscena = resolver)) // la imagen de FLUX.2: { url, sinNombre }
    famoso = null
    famosoImagen = null
    promptBloqueado = null
    mejora = null
    segundosFlux2 = null
    ampliadaComparada = null
    // Lo que el clasificador y el detector de estilos digan de ESTA imagen. Se limpia aquí: antes, si
    // alguno fallaba o no alcanzaba a contestar, la bitácora y los contadores (explícitos, personajes)
    // se quedaban con lo de la imagen anterior.
    const turnoAnalisis = ++analisisEnCurso
    lastClassification = null
    lastEstilos = []
    estadoCaravaggio = 'sin estilo agregado'
    estiloAutomatico = null
    caravaggioEnImagen = false
    // Caravaggio, el estilo automático, es solo para las imágenes de FLUX: va cuando el prompt no trae estilo
    // ni pide a un famoso, y le toca en un sorteo. La imagen espera a saberlo.
    let llevaCaravaggio = false
    let promptTomado = false // ya se dejó de esperar: lo que se sepa después no entra en la imagen
    let darEstilo, darEsFamoso
    const estiloRevisado = Promise.race([new Promise((resolver) => (darEstilo = resolver)), new Promise((seguir) => setTimeout(seguir, ESPERA_ESTILO_MS))])
    const anotarEstilo = (resultado, estilos = []) => {
      if (turnoAnalisis === analisisEnCurso) estiloAutomatico = { resultado, tarde: promptTomado, estilos }
    }
    const esFamoso = new Promise((resolver) => (darEsFamoso = resolver)) // lo dice el clasificador; null = no se pudo revisar
    const sortearCaravaggio = async () => {
      const toco = Math.random() < 0.5 // 50 y 50
      if (!toco) darEstilo() // va sin él, pida o no a un famoso: la imagen no espera al clasificador
      const famosoEnPrompt = await esFamoso
      if (turnoAnalisis !== analisisEnCurso) return
      // Si no se pudo revisar, tampoco se agrega.
      const resultado = famosoEnPrompt ? 'famoso' : !toco ? 'no_toco' : famosoEnPrompt === null ? 'sin_clasificar' : 'toco'
      llevaCaravaggio = resultado === 'toco'
      anotarEstilo(resultado)
      console.log('🎨 Estilo automático (Caravaggio):', resultado)
      // Si la imagen ya se pidió, el estilo no llegó a ella: el aviso dice lo que de verdad pasó.
      toastCaravaggio = $t(llevaCaravaggio && !promptTomado ? 'evaluation.caravaggioDynamic' : 'evaluation.noAutoStyle')
      // Si la de InstantID lleva estilo, «sin estilo agregado» confundiría: lo dicen los avisos junto a las imágenes.
      showToastCaravaggio = avisos.caravaggio && !famoso?.estilo?.id
      setTimeout(() => { showToastCaravaggio = false }, 4000)
    }
    // Fuera del try: el catch también lo usa, para anotar el error en la bitácora.
    let cleanedPrompt = ''
    // Para la bitácora (también la de errores): cómo se mejoró el prompt de esta imagen y el texto que
    // dio OpenAI. null = el intento no llegó a ese punto.
    let anotadoMejora = null
    // Lo que se le mandó a FLUX.2: { prompt, como, reescribir, sinNombre }. null = no se llegó a mandar.
    let enviado = null

    try {
      console.log('🎨 Generando imagen con prompt:', textContent)

      // Limpiar prompt: remover saltos de línea y espacios extra
      cleanedPrompt = textContent.replace(/\n/g, ' ').trim()
      originalPrompt = cleanedPrompt // Guardar el prompt original antes de modificarlo

      // Clasificar el prompt con OpenAI (no bloquea la generación)
      if (hasOpenAI) {
        import('$lib/openaiClassifier').then(async (m) => {
          try {
            const { classifyPrompt, summarizeLabels } = m
            // Con la bandera «Guardar cuál personaje aparece», el clasificador dice además cuáles son.
            const cls = await classifyPrompt(textContent, { personajes: avisos.clasificar_personajes === true || modoFamosos !== null })
            if (cls.ok) {
              darEsFamoso(cls.labels.includes('specific_character'))
              // Guardar clasificación para usar en registro (si ya se está creando otra imagen, no es de esa)
              if (turnoAnalisis === analisisEnCurso) {
                // Los nombres que se pidieron solo para la prueba de los famosos no van a la estadística.
                lastClassification = avisos.clasificar_personajes === true ? cls : { ...cls, characters: [] }
                if (modoFamosos) darSinNombre(lanzarFamoso(cls, { modo: modoFamosos, quitarNombre, prompt: originalPrompt, escena }))
              }
              const summary = summarizeLabels(cls.labels)
              toastClassification = $t('evaluation.promptType') + summary
              console.log('✅ Clasificación:', cls.labels, '| Razones:', cls.reasons)
            } else {
              toastClassification = $t('evaluation.classifierError')
              console.warn('Clasificación fallida:', cls.error || 'sin detalle')
            }
            // Mostrar toast en dev o si está encendido en /admin → Banderas
            if (isDev || avisos.clasificacion) {
              showToastClassification = true
              setTimeout(() => { showToastClassification = false }, 4000)
            }
            showToast = false // Ocultar el toast inicial "Analizando prompt"
          } catch (e) {
            toastClassification = $t('evaluation.classifierError')
            console.warn('Clasificación error:', e?.message)
            // Mostrar toast en dev o si está encendido en /admin → Banderas
            if (isDev || avisos.clasificacion) {
              showToastClassification = true
              setTimeout(() => { showToastClassification = false }, 4000)
            }
            showToast = false // Ocultar el toast inicial "Analizando prompt"
          }
        }).finally(() => {
          // Si ya se dieron, esto no cambia nada.
          darSinNombre(null)
          darEsFamoso(null)
        })

        // Detectar estilos artísticos
        import('$lib/openaiStyleDetector').then(async (m) => {
          let sorteo = null
          try {
            const { detectarEstilos } = m
            console.log('🎨 DETECCIÓN DE ESTILOS INICIADA')
            console.log('📝 Prompt:', cleanedPrompt)
            const estilosDetectados = await detectarEstilos(cleanedPrompt)
            console.log('🎨 Resultado de detección:', estilosDetectados)
            if (estilosDetectados.ok) {
              // Guardar para usar en registro (si ya se está creando otra imagen, no son de esa)
              if (turnoAnalisis === analisisEnCurso) lastEstilos = estilosDetectados.estilos
              console.log('💾 lastEstilos guardado:', lastEstilos)
              if (estilosDetectados.estilos.length > 0) {
                toastEstilos = $t('evaluation.styles') + estilosDetectados.estilos.join(', ')
                console.log('✅ Estilos encontrados:', estilosDetectados.estilos)
                anotarEstilo('traia', estilosDetectados.estilos)
              } else {
                toastEstilos = $t('evaluation.noStyles')
                console.log('ℹ️ Sin estilos detectados')
                sorteo = sortearCaravaggio()
              }
              console.log('📤 Toast estilos:', toastEstilos)
            } else {
              console.warn('⚠️ Error en detección de estilos')
              anotarEstilo('fallo')
              toastEstilos = $t('evaluation.styleDetectionError')
            }
            showToastEstilos = avisos.estilos
            showToast = false // Ocultar el toast inicial "Analizando prompt"
            setTimeout(() => { showToastEstilos = false }, 4000)
          } catch (e) {
            console.warn('⚠️ Error en detección de estilos:', e?.message)
            anotarEstilo('fallo')
            toastEstilos = '⚠️ Error detectando estilos'
            showToastEstilos = avisos.estilos
            showToast = false // Ocultar el toast inicial "Analizando prompt"
            setTimeout(() => { showToastEstilos = false }, 4000)
          }
          await sorteo
        }).finally(() => darEstilo())
      } else {
        darEstilo()
        console.info('ℹ️ OpenAI no disponible, se omite la clasificación y detección de estilos')
      }
      
      const explicitSeed = parseSeed(seedInput)
      if (explicitSeed === null) {
        randomizeSeed = true
      }
      const useRandom = randomizeSeed || explicitSeed === null
      if (!useRandom && explicitSeed !== null) {
        console.log('🎯 Seed solicitada:', explicitSeed)
      }

      // El servidor llama al Space con la cuenta de Hugging Face a la que le alcance la cuota (este sitio no
      // tiene tokens); aquí solo se le sugiere por cuál empezar.
      // Las banderas que preparan el prompt aplican con 'todos', o con 'admins' si crea un administrador.
      const aplica = (valor) => valor === 'todos' || (valor === 'admins' && esAdmin)
      // Antes de crear, OpenAI mejora el prompt (y ya lo deja en inglés) o, si esa bandera no aplica,
      // solo lo traduce al inglés: nunca las dos consultas. Se pide de una vez, mientras se elige la
      // cuenta de Hugging Face.
      const modoOpenAI = aplica(avisos.refinar_openai) ? 'mejorar' : aplica(avisos.traducir_prompt) ? 'traducir' : null
      const paraOpenAI = cleanedPrompt
      const pideMejora = modoOpenAI ? mejorarPrompt(paraOpenAI, modoOpenAI) : null
      const sugerida = await cuentaSugerida()
      // El prompt sin el nombre del famoso ya viene en inglés y con su descripción: ni se mejora ni se traduce.
      const esperarSinNombre = (ms) => Promise.race([promptSinNombre, new Promise((seguir) => setTimeout(seguir, ms))])
      let sinNombre = quitarNombre ? await esperarSinNombre(ESPERA_SIN_NOMBRE_MS) : null // undefined = aún no llega
      if (sinNombre === undefined && famoso?.nombres.length > 1) sinNombre = await esperarSinNombre(ESPERA_SEGUNDO_FAMOSO_MS)
      sinNombre ??= null
      if (sinNombre) famoso.prompt = sinNombre
      const respuestaMejora = pideMejora && !sinNombre ? await pideMejora : null
      // Al traducir, un prompt que ya estaba en inglés regresa igual: no cambió nada.
      const comparable = (texto) => texto.replace(/\s+/g, ' ').trim().toLowerCase()
      const estadoOpenAI = !respuestaMejora ? null
        : !respuestaMejora.ok ? 'fallo'
        : modoOpenAI === 'traducir' && comparable(respuestaMejora.prompt) === comparable(paraOpenAI) ? 'igual'
        : 'ok'
      const deOpenAI = estadoOpenAI === 'ok' ? respuestaMejora.prompt : null
      await estiloRevisado
      promptTomado = true
      // Si OpenAI no preparó el prompt, se crea con el que escribió la persona. Caravaggio, si lo lleva, va al
      // final del que se use, en su idioma.
      const sinEstilo = sinNombre ?? deOpenAI ?? originalPrompt
      const conEstilo = llevaCaravaggio ? conCaravaggio(sinEstilo, deOpenAI || estadoOpenAI === 'igual' ? 'en' : 'es') : null
      caravaggioEnImagen = conEstilo !== null
      if (caravaggioEnImagen) {
        cleanedPrompt = conCaravaggio(originalPrompt, 'es') ?? originalPrompt // para la bitácora, si la imagen falla
        estadoCaravaggio = 'Caravaggio'
      }
      if (estadoOpenAI) mejora = { modo: modoOpenAI, estado: estadoOpenAI, prompt: deOpenAI, motivo: respuestaMejora.error }
      const pedido = {
        prompt: conEstilo ?? sinEstilo,
        seed: useRandom ? 0 : explicitSeed,
        randomize_seed: useRandom,
        proveedor: sugerida
      }
      // Bandera «Mejorar el prompt con FLUX.2»: lo reescribe el reescritor de su Space, salvo que OpenAI
      // ya lo haya mejorado (no se reescribe dos veces). Uno solo traducido sí se le manda a reescribir.
      // Con la comparación prendida manda su modo, para que FLUX.2 y FLUX.3 reciban lo mismo.
      const refinar = aplica(avisos.refinar_prompt) && !sinNombre && !(modoOpenAI === 'mejorar' && deOpenAI)
      const reescribir = comparar ? modoComparar === 'reescrito' : refinar
      const conOpenAI = sinNombre ? { modo: 'sin_nombre', estado: 'ok' } : estadoOpenAI ? { modo: modoOpenAI, estado: estadoOpenAI } : null
      anotadoMejora = { como: comoSeMejoro(conOpenAI, reescribir), prompt: sinNombre ?? deOpenAI }
      const inicioFlux2 = Date.now()
      const comoVa =
        sinNombre ? `con una descripción en lugar de ${enLista.format(famoso.nombres)}`
        : deOpenAI ? `ya ${modoOpenAI === 'traducir' ? 'traducido al inglés' : 'mejorado con OpenAI'}`
        : 'tal como lo escribiste'
      enviado = { prompt: pedido.prompt, como: comoVa + (caravaggioEnImagen ? ' y con el estilo Caravaggio al final' : ''), reescribir, sinNombre: sinNombre !== null }
      const principal = generarImagen({ ...pedido, reescribir })
      // FLUX.3 sale a la par con el mismo prompt y semilla.
      if (comparar) lanzarFlux3({ ...pedido, modo: modoComparar })
      if (compararPro) lanzarFlux3Pro({ prompt: pedido.prompt, modo: modoComparar })
      const result = await principal
      segundosFlux2 = (Date.now() - inicioFlux2) / 1000

      console.log('📦 Respuesta del servidor:', result)
      const imageUrl = result?.url || null
      if (!imageUrl) {
        throw new Error('No se obtuvo URL de imagen del Space')
      }
      const seed = result.seed ?? null

      generatedImage = imageUrl
      darEscena({ url: imageUrl, sinNombre: sinNombre !== null })
      medir(sinCuenta ? 'imagen_gratis' : 'imagen_creada')
      fondo?.zaz()
      terminarGalaxia()
      showFullImage = false
      showRating = PEDIR_CALIFICACION // Mostrar componente de calificación (si está prendido)
      showAdvice = MOSTRAR_CONSEJO // Mostrar recuadro de consejos (si está prendido)
      userRating = 0 // Resetear calificación
      currentAdvice = getRandomAdvice() // Obtener consejo aleatorio
      // El ID se asignará cuando la API retorne el id del registro
      console.log('✅ Imagen generada. URL:', imageUrl)
      console.log('🔑 Seed usado:', seed)
      lastSeed = seed ?? null
      if (isDev && !useRandom && explicitSeed !== null && seed !== explicitSeed) {
        console.warn('⚠️ Seed devuelta difiere de la solicitada:', explicitSeed, '->', seed)
      }
      if (isDev && !useRandom && explicitSeed !== null && seed === explicitSeed) {
        seedInput = explicitSeed.toString()
      }
      progress = 100

      if (sinCuenta) {
        // Sin cuenta: lo que le queda, la cuota de la cuenta de HF que se usó y la bitácora; nada más.
        if (result.gratis) gratis = result.gratis
        await descontarCuota(result.proveedor)
        const registro = await registrarGeneracionEnAPI(auth.currentUser, originalPrompt, seed, result.proveedor, lastClassification, lastEstilos, estadoCaravaggio, anotadoMejora)
        if (registro.ok && registro.id) lastId = registro.id
        return
      }

      console.log('📝 Logs archivados en MariaDB...')

      console.log('📊 Incrementando contador de usos...')
      await incrementarUsos($user)

      console.log('� Restando crédito al usuario...')
      await restarCredito($user)

      console.log('�🔄 Actualizando cuota del proveedor...')
      await descontarCuota(result.proveedor)

      console.log('📊 Actualizando ritmo en Firestore...')
      await actualizarRitmo($user)

      console.log('⏰ Actualizando último uso...')
      await actualizarUltimoUso($user)

      console.log('⏰ Actualizando contador de generaciones esta hora...')
      await actualizarEstahora($user.uid)

      console.log('🔍 Evaluando umbrales de action_call...')
      await evaluarActionCall($user.uid)

      // Verificar si la clasificación incluye "explicit" e incrementar contador
      if (lastClassification && lastClassification.ok && lastClassification.labels && lastClassification.labels.includes('explicit')) {
        console.log('⚠️ Prompt explícito detectado, incrementando contador...')
        await incrementarExplicitCounter($user)
        
        // Verificar si explicit_counter > 3 para mostrar advertencia
        try {
          const userDocRef = await getUserDocRefByUid($user.uid)
          if (userDocRef) {
            const userDocSnap = await getDoc(userDocRef)
            if (userDocSnap.exists()) {
              const explicitCount = userDocSnap.data().explicit_counter || 0
              if (explicitCount > 3) {
                toastMessage = $t('toasts.explicitCounterHigh')
                showToast = true
                setTimeout(() => { showToast = false }, 3000)
              }
            }
          }
        } catch (error) {
          console.warn('⚠️ Error verificando explicit_counter:', error)
        }
      }
      
      // Verificar si la clasificación incluye "specific_character" e incrementar contador
      if (lastClassification && lastClassification.ok && lastClassification.labels && lastClassification.labels.includes('specific_character')) {
        console.log('👤 Prompt de personaje específico detectado, incrementando contador...')
        await incrementarCounterPersonaje($user)
      }

      // Registrar generación en MariaDB
      console.log('📊 Registrando en MariaDB...')
      console.log('🎨 lastEstilos al registrar:', lastEstilos)
      console.log('🎨 estadoCaravaggio:', estadoCaravaggio)
      const registroResult = await registrarGeneracionEnAPI($user, originalPrompt, seed, result.proveedor, lastClassification, lastEstilos, estadoCaravaggio, anotadoMejora)
      if (registroResult.ok && registroResult.id) {
        lastId = registroResult.id
        console.log('📝 ID de registro guardado:', lastId)
      }
      
    } catch (err) {
      console.error('❌ Error generando imagen:', err)
      const caso = casoDeError(err)
      generatedImage = null
      // Sin cuenta, que se acaben las gratis no es una falla: en vez del error rojo, la invitación a entrar.
      if (PIDEN_CUENTA.has(caso)) {
        if (caso === 'gratisAgotado' || caso === 'gratisHoy') {
          gratis = { ...(gratis ?? { activo: true, porVisitante: 3, usadas: 0 }), quedan: 0, motivo: err.motivo }
          invitarSinGratis()
          return
        }
        // Faltaba la verificación anti-robots: se vuelve a preguntar, para pasarla en el siguiente intento.
        if (caso === 'reto') consultarGratis()
        pedirCuenta(caso)
        return
      }
      // Al usuario, un mensaje que diga qué pasó y qué hacer; el detalle va a la consola y a la bitácora.
      error = $t(`errores.${caso}`)
      errorReintentable = SE_PUEDE_REINTENTAR.has(caso)
      if (caso === 'filtro' && esAdmin && !sinCuenta) promptBloqueado = enviado
      if (caso === 'sesion') pedirCuenta()

      // Guardar log de error en la bitácora (también el de quien usa las gratis sin cuenta)
      const quien = $user ?? (auth.currentUser?.isAnonymous ? auth.currentUser : null)
      if (quien) {
        await registrarErrorEnAPI(quien, cleanedPrompt, err.message, err.proveedor ?? 'ninguna', anotadoMejora)
      }
    } finally {
      darEscena({ url: null, sinNombre: enviado?.sinNombre }) // si ya se dio la imagen, esto no cambia nada
      clearInterval(progressInterval)
      isLoading = false
      anotando = false
      progress = 0
      // Ocultar toast unos segundos después de terminar
      setTimeout(() => { showToast = false }, 2500)
    }
  }
  // Con la pestaña Face ID apagada (Banderas) se regresa a «Imagen», también quien la tenía abierta;
  // si estaba generando, al terminar.
  $effect.pre(() => {
    if (!avisos.faceid && activeTab !== 'generate' && !isLoading) {
      activeTab = 'generate'
    }
  });
  // Asegurar campos de usuario cuando ingresa o inicia sesión (una sola vez)
  $effect.pre(() => {
    if ($user && !fieldsCleaned) {
      fieldsCleaned = true
      asegurarCamposUsuario($user.uid).catch(err => {
        console.warn('⚠️ Error asegurando campos al cargar:', err)
      })
      limpiarCamposDebug($user.uid).catch(err => {
        console.warn('⚠️ Error limpiando campos de debug:', err)
      })
    }
  });
  // Obtener precio cuando se abre el modal
  $effect.pre(() => {
    if (showActionCallModal && $user) {
      obtenerPrecioActual($user.uid).then(priceInfo => {
        if (priceInfo) {
          modalPrice = priceInfo
        }
        if (!priceInfo?.prueba) medirOferta(priceInfo)
        momento('oferta', { precio: precioDe(priceInfo) })
      })
    }
  });
  // Quien se fue a pagar y volvió: su compra se mide cuando la cuenta ya tiene el acceso (analitica.js).
  // Si el aviso de Stripe tarda más que la visita, se mide en la siguiente.
  $effect(() => {
    const uid = $user?.uid
    if (!uid || !compraPorConfirmar(uid)) return
    return escucharAccesoDePorVida(uid, () => medirCompra(uid))
  });
  $effect.pre(() => {
    if (!welcomeShownInSession && !sessionStorage.getItem('welcomeShown')) {
      welcomeShownInSession = true
      // La bienvenida se prende o se apaga desde /admin → Banderas: se espera a saberlo (2 s como
      // mucho; si Firestore no contesta, sale) para que no aparezca y se quite.
      Promise.race([avisosListos, new Promise((listo) => setTimeout(listo, 2000))]).then(() => {
        if (avisos.bienvenida) showWelcomeModal = true
      })
    }
  });
  // Detectar idioma cuando el usuario se loguea
  $effect.pre(() => {
    if ($user && !userLanguageSet) {
      detectUserLanguage()
    }
  });
  // Sin cuenta de Google: cuántas imágenes gratis le quedan (al cargar la página y al cerrar sesión).
  $effect(() => {
    if ($loading || $user) return
    untrack(consultarGratis)
  });
  // Limpiar imagen y texto cuando cierra sesión
  $effect.pre(() => {
    if (!$user) {
      generatedImage = null
      textContent = ''
    }
  });
  // Cerrar el modal de login después de unos segundos cuando el usuario se loguea
  $effect.pre(() => {
    if ($user && showLoginPrompt) {
      setTimeout(() => {
        showLoginPrompt = false
      }, 2500)
    }
  });
</script>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    padding: 0;
    overflow-x: hidden;
  }

  .toast {
    position: fixed;
    bottom: 2rem;
    right: 2rem;
    background: white;
    color: #333;
    padding: 1rem 1.5rem;
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    z-index: 999;
    animation: slideInRight 0.3s ease;
    font-weight: 500;
  }

  .toast-classification {
    bottom: 5.5rem;
    right: 2rem;
  }

  .toast-estilos {
    bottom: 9rem;
    right: 2rem;
  }

  .toast-caravaggio {
    bottom: 12.5rem;
    right: 2rem;
  }

  .toast-language {
    bottom: 16rem;
    right: 2rem;
  }

  @keyframes slideInRight {
    from {
      transform: translateX(400px);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }

  .rating-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.3);
    cursor: pointer;
    z-index: 998;
  }

  .rating-box {
    background: rgba(255, 255, 255, 0.95);
    border-radius: 12px;
    padding: 8px 20px;
    margin-bottom: 20px;
    box-shadow: 0 0 25px rgba(255, 255, 255, 0.9), 0 4px 12px rgba(0, 0, 0, 0.2);
    text-align: center;
    position: relative;
    z-index: 999;
  }

  .rating-title {
    color: #0052cc;
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 2px 0;
  }

  .stars-container {
    display: flex;
    justify-content: center;
    gap: 10px;
  }

  .star {
    background: none;
    border: none;
    font-size: 36px;
    cursor: pointer;
    color: #ddd;
    transition: all 0.2s ease;
    padding: 5px;
    border-radius: 8px;
  }

  .star:hover {
    color: #ffd700;
    transform: scale(1.2);
  }

  .star.filled {
    color: #ffd700;
  }

  .advice-box {
    background: rgba(255, 255, 255, 0.95);
    border-radius: 12px;
    padding: 8px 20px;
    margin-bottom: 20px;
    box-shadow: 0 0 25px rgba(255, 255, 255, 0.9), 0 4px 12px rgba(0, 0, 0, 0.2);
    text-align: center;
    position: relative;
    z-index: 999;
    max-width: 600px;
    margin-left: auto;
    margin-right: auto;
  }

  .advice-text {
    color: #0052cc;
    font-size: 14px;
    font-weight: 500;
    margin: 0;
    line-height: 1.4;
  }

  main {
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial;
    background: linear-gradient(135deg, #0052cc 0%, #004999 50%, #003366 100%);
    min-height: 100vh;
    color: white;
    display: flex;
    flex-direction: column;
    overflow-x: hidden;
    /* El fondo animado (FondoCristal) va con z-index -1: asi queda encima de este degradado y
       debajo de todo lo demas. */
    isolation: isolate;
    /* Sobre ese fondo los campos van de vidrio oscuro y los textos sueltos llevan sombra, para
       que se lean aunque pase un fragmento claro por detras. */
    --vidrio: rgba(3, 18, 56, 0.62);
    --vidrio-claro: rgba(6, 28, 78, 0.62);
    --sombra-texto: 0 1px 3px rgba(0, 10, 38, 0.9), 0 0 10px rgba(0, 10, 38, 0.55);
  }
  
  /* Cabecera de vidrio oscuro, como los campos: deja ver el caleidoscopio difuminado detrás. */
  .header-top {
    position: relative;
    z-index: 20;
    background: rgba(3, 14, 44, 0.55);
    -webkit-backdrop-filter: blur(14px) saturate(140%);
    backdrop-filter: blur(14px) saturate(140%);
    border-bottom: 1px solid rgba(140, 190, 255, 0.16);
    box-shadow: 0 10px 30px rgba(0, 6, 24, 0.35);
    padding: 0.3rem 2rem;
    display: flex;
    justify-content: space-between;
    align-items: center;
    /* Colores del botón de sesión (LoginButton), que en /admin va sobre una cabecera blanca. */
    --login-tinta-2: rgba(255, 255, 255, 0.78);
    --login-hover: rgba(255, 255, 255, 0.1);
    --login-anillo: rgba(255, 255, 255, 0.35);
    --login-menu-fondo: rgba(6, 20, 56, 0.96);
    --login-menu-borde: rgba(140, 190, 255, 0.22);
    --login-menu-sombra: 0 12px 32px rgba(0, 6, 24, 0.55);
    --login-menu-tinta: rgba(255, 255, 255, 0.92);
    --login-menu-tinta-2: rgba(255, 255, 255, 0.6);
    --login-menu-linea: rgba(255, 255, 255, 0.08);
    --login-menu-hover: rgba(255, 255, 255, 0.08);
    --login-menu-enlace: #9cc8ff;
    --login-menu-peligro: #ff9b9b;
  }

  /* Filo de cristal: una línea de luz a lo largo del borde de abajo. */
  .header-top::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(110, 180, 255, 0.75) 30%, rgba(170, 140, 255, 0.6) 70%, transparent);
    pointer-events: none;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 2rem;
  }

  .logo {
    font-weight: bold;
    color: white;
    text-shadow: 0 0 14px rgba(120, 180, 255, 0.45);
    font-size: 1.1rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    text-decoration: none;
    transition: color 0.3s ease;
  }

  .logo:hover {
    color: #a9d0ff;
  }

  .nav-links {
    display: flex;
    gap: 2rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .nav-links a {
    color: #666;
    text-decoration: none;
    font-size: 0.95rem;
    transition: color 0.3s ease;
  }

  .nav-links a:hover {
    color: #2563eb;
  }

  .header-right {
    display: flex;
    align-items: center;
    gap: 15px;
    margin-left: auto;
  }

  .header-right a {
    background: #2563eb;
    color: white;
    padding: 0.6rem 1.5rem;
    border-radius: 6px;
    text-decoration: none;
    font-weight: 500;
    transition: all 0.3s ease;
  }

  .header-right a:hover {
    background: #1e53a0;
    transform: translateY(-2px);
  }

  /* Teléfono: todo en un renglón, sin que nada se salga de la pantalla. */
  @media (max-width: 600px) {
    .header-top {
      padding: 0.4rem 0.75rem;
      gap: 0.5rem;
    }

    .logo {
      font-size: 1rem;
      gap: 0.3rem;
      white-space: nowrap;
    }

    .header-right {
      gap: 8px;
    }
  }

  /* Teléfonos muy angostos (320 px): un poco más apretado todavía. */
  @media (max-width: 359px) {
    .header-top {
      padding: 0.4rem 0.5rem;
      gap: 0.35rem;
    }

    .logo {
      font-size: 0.92rem;
    }

    .header-right {
      gap: 6px;
    }
  }
  
  .content {
    /* El 100 % de ancho ya incluye el relleno: si no, todo quedaba 2rem corrido a la derecha. */
    box-sizing: border-box;
    padding: 2rem;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
  }

  /* Pestaña de generar: el prompt y su botón van al centro de la pantalla (que es también el
     centro del caleidoscopio); el relleno de abajo compensa lo que ocupa la cabecera arriba. */
  .content.centrado {
    justify-content: center;
    padding-bottom: calc(2rem + 70px);
  }

  /* El prompt y el botón van juntos, como una sola pieza. */
  .content.centrado .text-area-container {
    margin-bottom: 0.5rem;
  }

  .content.centrado .button-container {
    margin-top: 0.5rem;
  }
  
  .header {
    display: none;
  }
  
  .text-area-container {
    margin: 2rem 0;
    display: flex;
    justify-content: center;
    width: 100%;
  }

  .seed-container {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 1.5rem;
    width: 100%;
    max-width: 600px;
    margin: -0.5rem auto 1rem auto;
    flex-wrap: wrap;
  }

  .seed-input {
    display: flex;
    flex-direction: column;
    flex: 1 1 220px;
  }

  .seed-label {
    font-size: 0.9rem;
    color: rgba(255, 255, 255, 0.8);
    text-shadow: var(--sombra-texto);
    margin-bottom: 0.4rem;
  }

  .seed-input input {
    padding: 0.7rem 0.9rem;
    border-radius: 8px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    background-color: var(--vidrio);
    color: white;
    font-size: 1rem;
  }

  .seed-input input:focus {
    outline: none;
    border-color: rgba(255, 255, 255, 0.8);
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.1);
  }

  .seed-toggle {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: rgba(255, 255, 255, 0.85);
    text-shadow: var(--sombra-texto);
    cursor: pointer;
    font-size: 0.95rem;
  }

  .seed-toggle input {
    width: 18px;
    height: 18px;
  }

  .seed-last {
    font-size: 0.9rem;
    color: rgba(255, 255, 255, 0.75);
    text-shadow: var(--sombra-texto);
  }
  
  .button-container {
    margin: 1.5rem 0;
    display: flex;
    justify-content: center;
    width: 100%;
  }
  
  /* Ocupa el lugar del botón mientras gira el vórtice, para que nada brinque de sitio. */
  .vortice-ancla {
    width: 200px;
    height: 3rem;
  }

  .create-button {
    background: #4A90E2;
    color: white;
    border: 2px solid #4A90E2;
    padding: 0.7rem 2rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 1rem;
    font-weight: bold;
    transition: all 0.3s ease;
  }
  
  .create-button:hover {
    background: #357ABD;
    border-color: #357ABD;
    transform: translateY(-2px);
    box-shadow: 0 4px 12px rgba(74, 144, 226, 0.4);
  }
  
  .create-button:disabled {
    background: rgba(255, 255, 255, 0.2);
    color: rgba(255, 255, 255, 0.5);
    cursor: not-allowed;
    border-color: rgba(255, 255, 255, 0.2);
  }
  
  .create-button:disabled:hover {
    background: rgba(255, 255, 255, 0.2);
    transform: none;
  }
    .login-prompt {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: white;
    padding: 2rem;
    border-radius: 16px;
    box-shadow: 
      0 0 30px rgba(74, 144, 226, 0.6), 
      0 0 60px rgba(74, 144, 226, 0.3),
      0 8px 32px rgba(0, 0, 0, 0.15);
    z-index: 2000;
    text-align: center;
    animation: slideIn 0.3s ease;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1.5rem;
    /* En teléfono cabe en la pantalla (antes, con el relleno, medía 414 px y se salía por los lados). */
    box-sizing: border-box;
    min-width: min(350px, calc(100vw - 2rem));
    max-width: calc(100vw - 2rem);
  }

  @keyframes slideIn {
    from {
      transform: translate(-50%, -60%);
      opacity: 0;
    }
    to {
      transform: translate(-50%, -50%);
      opacity: 1;
    }
  }

  .login-prompt-text {
    color: #333;
    font-size: 1.1rem;
    font-weight: 500;
    margin-bottom: 1.5rem;
  }

  .login-prompt-backdrop {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: 1999;
  }
    .image-container {
    margin-top: 3rem;
    display: flex;
    justify-content: center;
    min-height: 300px;
    width: 100%;
  }
  
  .image-display {
    width: 100%;
    max-width: 600px;
    padding: 1.5rem;
    border: 2px dashed rgba(255, 255, 255, 0.3);
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--vidrio);
    color: rgba(255, 255, 255, 0.6);
    text-align: center;
  }
  
  .image-display img {
    max-width: 100%;
    max-height: 100%;
    border-radius: 8px;
    object-fit: contain;
  }

  /* Comparación FLUX.2 / FLUX.3: dos recuadros como el de la imagen, lado a lado (uno sobre otro en
     el teléfono). */
  .comparacion {
    margin-top: 3rem;
    width: 100%;
    max-width: 1100px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.25rem;
    align-items: start;
  }

  .comparacion.tres {
    max-width: 1400px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  /* Cuatro: dos filas de dos, para que cada imagen siga viéndose grande. */
  .comparacion.cuatro {
    max-width: 1100px;
  }

  @media (max-width: 1000px) {
    .comparacion.tres {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 720px) {
    .comparacion,
    .comparacion.tres {
      grid-template-columns: 1fr;
    }
  }

  .comparacion-modo {
    grid-column: 1 / -1;
    margin: 0;
    text-align: center;
    font-size: 0.9rem;
    color: rgba(255, 255, 255, 0.75);
  }

  /* Prueba «Famosos con Face ID»: con qué prompt salieron. Es texto para leerse: lleva fondo, como la ficha. */
  .comparacion-modo.famoso-prompt {
    justify-self: center;
    padding: 0.6rem 1rem;
    border-radius: 12px;
    background: rgba(4, 12, 40, 0.72);
    color: rgba(255, 255, 255, 0.85);
    overflow-wrap: anywhere;
  }

  /* Fuera de la rejilla no hay nada que las separe de lo de arriba. */
  .nota-caravaggio.suelta,
  .nota-instantid.suelta {
    margin-top: 1.25rem;
  }

  /* Prueba «Famosos con Face ID»: de quién es cada cara y el crédito de la foto. Con dos, lado a lado como en la
     imagen (una sobre otra en el teléfono). */
  .famoso-ficha {
    margin-top: 1.25rem;
    display: grid;
    gap: 0.6rem 2rem;
    padding: 0.6rem 1rem;
    border-radius: 12px;
    background: rgba(4, 12, 40, 0.72);
    font-size: 0.9rem;
    line-height: 1.45;
    color: rgba(255, 255, 255, 0.85);
  }

  .famoso-ficha.dos {
    max-width: 1100px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 720px) {
    .famoso-ficha.dos {
      grid-template-columns: 1fr;
    }
  }

  .famoso-persona {
    display: flex;
    align-items: center;
    gap: 0.9rem;
  }

  .famoso-ficha img {
    flex: none;
    width: 64px;
    height: 64px;
    border-radius: 8px;
    object-fit: cover;
    object-position: top;
  }

  .famoso-ficha p {
    margin: 0;
    max-width: 640px;
    overflow-wrap: anywhere;
  }

  .famoso-ficha a {
    color: inherit;
  }

  .comparada-aviso {
    margin: 0;
    font-size: 0.85rem;
    color: rgba(255, 255, 255, 0.7);
  }

  .comparada {
    margin: 0;
    padding: 1rem;
    border: 2px dashed rgba(255, 255, 255, 0.3);
    border-radius: 12px;
    background: var(--vidrio);
    color: rgba(255, 255, 255, 0.85);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 200px;
  }

  .comparada figcaption {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.5rem;
    font-size: 0.95rem;
  }

  .comparada figcaption span {
    color: rgba(255, 255, 255, 0.65);
    font-variant-numeric: tabular-nums;
  }

  .comparada img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 8px;
  }

  .comparada-nota {
    margin: auto 0;
    text-align: center;
    color: rgba(255, 255, 255, 0.7);
  }

  .comparada-espera {
    margin: auto 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    color: rgba(255, 255, 255, 0.75);
    aspect-ratio: 1;
  }

  .comparada-giro {
    width: 1.1rem;
    height: 1.1rem;
    border: 2px solid rgba(255, 255, 255, 0.25);
    border-top-color: rgba(255, 255, 255, 0.9);
    border-radius: 50%;
    animation: comparada-gira 0.9s linear infinite;
  }

  @keyframes comparada-gira {
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .comparada-giro {
      animation-duration: 3s;
    }
  }

  .comparada-prompt {
    font-size: 0.85rem;
    color: rgba(255, 255, 255, 0.7);
  }

  .comparada-prompt summary {
    cursor: pointer;
  }

  .comparada-prompt p {
    margin: 0.5rem 0 0;
    line-height: 1.45;
  }

  /* Bandera «Mejorar el prompt con OpenAI»: cómo quedó el prompt, bajo la imagen (solo administradores). */
  .nota-mejora {
    width: 100%;
    max-width: 600px;
    margin: 0.75rem auto 0;
    text-align: left;
  }

  .nota-mejora.en-comparacion {
    grid-column: 1 / -1;
    max-width: 800px;
    margin: 0 auto;
    text-align: center;
  }

  .image-wrapper {
    position: relative;
    width: 100%;
    /* La imagen llega de golpe, junto con el destello del fondo. */
    animation: llega-imagen 0.75s cubic-bezier(0.2, 0.9, 0.25, 1.1) both;
  }

  @keyframes llega-imagen {
    0% { opacity: 0; transform: scale(0.55) rotate(-4deg); filter: brightness(3) blur(14px); }
    45% { opacity: 1; filter: brightness(1.7) blur(2px); }
    100% { opacity: 1; transform: none; filter: none; }
  }

  @media (prefers-reduced-motion: reduce) {
    .image-wrapper {
      animation: none;
    }
  }

  .image-actions {
    position: absolute;
    top: 10px;
    right: 10px;
    display: flex;
    gap: 8px;
    z-index: 10;
  }

  .action-btn {
    background: rgba(0, 0, 0, 0.6);
    border: none;
    border-radius: 50%;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.2rem;
    cursor: pointer;
    transition: all 0.2s ease;
    color: white;
  }

  .action-btn:hover {
    background: rgba(0, 0, 0, 0.8);
    transform: scale(1.1);
  }

  .action-btn:active {
    transform: scale(0.95);
  }
  
  .create-button:active {
    transform: scale(0.98);
  }

  /* Imágenes gratis sin cuenta: cuántas quedan, pegado al botón de crear; y, cuando ya no quedan,
     la invitación a entrar en un recuadro azul (es un aviso, no un error). */
  .gratis-nota {
    box-sizing: border-box;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.45rem 0.8rem;
    max-width: 600px;
    margin: -0.6rem auto 0;
    padding: 0.45rem 0.95rem;
    /* El mismo vidrio que el prompt, para que se lea igual sobre cualquier parte del fondo. */
    background-color: var(--vidrio);
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 8px;
    text-align: center;
    color: rgba(255, 255, 255, 0.9);
    font-size: 0.92rem;
    line-height: 1.45;
  }

  .gratis-nota.agotadas {
    margin-top: 0;
    padding: 0.9rem 1rem;
    background-color: var(--vidrio);
    background-image: linear-gradient(rgba(74, 144, 226, 0.2), rgba(74, 144, 226, 0.2));
    border-color: rgba(74, 144, 226, 0.6);
    color: #dbeafe;
  }

  .gratis-nota.verificando {
    flex-direction: column;
    padding: 0.6rem 0.95rem;
  }

  /* Mientras Cloudflare no pida su casilla, el recuadro no se ve ni ocupa lugar. */
  .gratis-nota.verificando.callada {
    margin: 0 auto;
    padding: 0;
    border: 0;
    background: none;
  }

  .caja-reto:empty {
    display: none;
  }

  .gratis-entrar {
    background: transparent;
    color: white;
    border: 1px solid rgba(255, 255, 255, 0.55);
    border-radius: 6px;
    padding: 0.3rem 0.85rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .gratis-entrar:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .gratis-entrar.principal {
    background: #4A90E2;
    border-color: #4A90E2;
    font-weight: 600;
    padding: 0.45rem 1.1rem;
  }

  .gratis-entrar.principal:hover {
    background: #357ABD;
    border-color: #357ABD;
  }

  .gratis-entrar:focus-visible {
    outline: 2px solid white;
    outline-offset: 2px;
  }

  .error-message {
    margin-top: 1rem;
    padding: 1rem;
    background: rgba(220, 38, 38, 0.1);
    color: #fca5a5;
    border: 1px solid rgba(220, 38, 38, 0.3);
    border-radius: 6px;
    text-align: center;
    max-width: 600px;
    margin-left: auto;
    margin-right: auto;
  }
  
  .reintentar {
    display: block;
    margin: 0.7rem auto 0;
    background: transparent;
    color: #fecaca;
    border: 1px solid rgba(254, 202, 202, 0.6);
    border-radius: 6px;
    padding: 0.35rem 1rem;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }

  .reintentar:hover {
    background: rgba(254, 202, 202, 0.12);
  }

  .reintentar:focus-visible {
    outline: 2px solid #fecaca;
    outline-offset: 2px;
  }

  .progress-bar {
    width: 100%;
    max-width: 600px;
    height: 6px;
    background: #e0e0e0;
    border-radius: 3px;
    margin: 1.5rem auto;
    overflow: hidden;
  }
  
  .progress-fill {
    height: 100%;
    background: linear-gradient(90deg, #2196F3, #1976D2);
    transition: width 0.2s ease;
  }
  
  .provider-info {
    text-align: center;
    margin-top: 0.5rem;
    font-size: 0.9rem;
    color: #666;
  }

  .fullscreen-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.7);
    z-index: 2000;
  }

  .fullscreen-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    /* Mide lo que la imagen: con left al 50 %, si no, solo disponía de media pantalla de ancho. */
    width: max-content;
    z-index: 2001;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .fullscreen-modal img {
    /* Contra la pantalla y no en %: la caja no tiene alto propio, y las verticales salían cortadas. */
    max-width: 90vw;
    max-height: 90vh;
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  }

  .close-fullscreen {
    position: absolute;
    top: 12px;
    right: 12px;
    background: rgba(0, 0, 0, 0.7);
    border: none;
    border-radius: 999px;
    width: 40px;
    height: 40px;
    color: white;
    font-size: 1.1rem;
    cursor: pointer;
    transition: background 0.2s ease;
  }

  .close-fullscreen:hover {
    background: rgba(0, 0, 0, 0.9);
  }

  .modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    backdrop-filter: blur(4px);
  }

  .modal-box {
    background: rgba(255, 255, 255, 0.98);
    border-radius: 16px;
    padding: 40px 30px;
    box-shadow: 0 0 40px rgba(255, 255, 255, 0.95), 0 0 80px rgba(0, 82, 204, 0.4), 0 8px 32px rgba(0, 0, 0, 0.2);
    text-align: center;
    max-width: 500px;
    width: 90%;
    position: relative;
    border: 1px solid rgba(255, 255, 255, 0.8);
  }

  .modal-box p {
    margin: 0;
    font-size: 32px;
    font-weight: 600;
    background: linear-gradient(135deg, #0052cc 0%, #004999 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
    letter-spacing: 1px;
    margin-bottom: 20px;
  }

  .modal-price {
    margin: 0 !important;
    margin-bottom: 20px !important;
    font-size: 24px !important;
    font-weight: 500 !important;
    color: #666 !important;
    background: none !important;
    -webkit-background-clip: unset !important;
    -webkit-text-fill-color: unset !important;
    background-clip: unset !important;
  }

  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: white;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* Modal de compra, con el lenguaje visual de Stripe: tarjeta blanca, tinta azul marino,
     botón morado a todo lo ancho con candado. */
  .compra {
    position: relative;
    box-sizing: border-box;
    width: 90%;
    max-width: 400px;
    padding: 32px 28px 22px;
    background: #fff;
    border-radius: 12px;
    box-shadow: 0 50px 100px -20px rgba(50, 50, 93, 0.35), 0 30px 60px -30px rgba(0, 0, 0, 0.45);
    color: #0a2540;
    text-align: left;
    overflow: hidden;
    outline: none;
  }

  .compra::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 4px;
    background: linear-gradient(90deg, #635bff 0%, #00d4ff 100%);
  }

  .compra-cerrar {
    position: absolute;
    top: 14px;
    right: 12px;
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    border-radius: 6px;
    color: #8792a2;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease;
  }

  .compra-cerrar:hover {
    background: #f6f9fc;
    color: #0a2540;
  }

  .compra-sello {
    display: inline-block;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(99, 91, 255, 0.1);
    color: #5046e5;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .compra h2 {
    margin: 12px 0 0;
    font-size: 21px;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.01em;
    color: #0a2540;
  }

  .compra-precio {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-height: 50px;
    margin-top: 14px;
  }

  .compra-monto {
    font-size: 42px;
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }

  .compra-moneda {
    font-size: 15px;
    font-weight: 600;
    color: #697386;
  }

  .compra-ventajas {
    list-style: none;
    margin: 16px 0 0;
    padding: 16px 0 0;
    border-top: 1px solid #e6ebf1;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .compra-ventajas li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 14px;
    line-height: 1.4;
    color: #425466;
  }

  .compra-ventajas svg {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .compra-boton {
    width: 100%;
    height: 46px;
    margin-top: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    background: #635bff;
    border: none;
    border-radius: 8px;
    color: #fff;
    font: inherit;
    font-size: 16px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 4px 6px rgba(50, 50, 93, 0.11), 0 1px 3px rgba(0, 0, 0, 0.08);
    transition: background 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
  }

  .compra-boton:hover:not(:disabled) {
    background: #5046e5;
    box-shadow: 0 7px 14px rgba(50, 50, 93, 0.16), 0 3px 6px rgba(0, 0, 0, 0.1);
    transform: translateY(-1px);
  }

  .compra-boton:active:not(:disabled) {
    transform: translateY(0);
  }

  .compra-boton:disabled {
    opacity: 0.8;
    cursor: wait;
  }

  .compra-boton:focus-visible,
  .compra-cerrar:focus-visible {
    outline: 2px solid #635bff;
    outline-offset: 2px;
  }

  .compra-seguro {
    margin: 16px 0 0;
    text-align: center;
    font-size: 12.5px;
    color: #697386;
  }

  .compra-seguro strong {
    color: #635bff;
    font-size: 15px;
    font-weight: 800;
    letter-spacing: -0.03em;
  }

  .compra-nota {
    margin: 3px 0 0;
    text-align: center;
    font-size: 11.5px;
    color: #8792a2;
  }

  .welcome-modal {
    max-width: 500px;
    overflow: visible;
  }

  .idioma-flotante {
    position: fixed;
    top: 12px;
    right: 16px;
    z-index: 20;
  }

  .welcome-idioma {
    display: flex;
    justify-content: flex-end;
    margin: -8px -8px 8px 0;
  }

  .welcome-title {
    font-size: 28px !important;
    font-weight: 700 !important;
    margin-bottom: 16px !important;
    background: none !important;
    -webkit-background-clip: unset !important;
    -webkit-text-fill-color: unset !important;
    background-clip: unset !important;
    color: #0052cc !important;
    letter-spacing: 0 !important;
  }

  .welcome-text {
    font-size: 16px !important;
    font-weight: 400 !important;
    color: #444 !important;
    line-height: 1.6 !important;
    margin-bottom: 16px !important;
    background: none !important;
    -webkit-background-clip: unset !important;
    -webkit-text-fill-color: unset !important;
    background-clip: unset !important;
    letter-spacing: 0 !important;
  }

  .welcome-subtitle {
    font-size: 16px !important;
    font-weight: 600 !important;
    color: #0052cc !important;
    margin-bottom: 12px !important;
    background: none !important;
    -webkit-background-clip: unset !important;
    -webkit-text-fill-color: unset !important;
    background-clip: unset !important;
    letter-spacing: 0 !important;
  }

  .welcome-text-final {
    font-size: 15px !important;
    font-weight: 400 !important;
    color: #666 !important;
    line-height: 1.5 !important;
    margin-bottom: 24px !important;
    background: none !important;
    -webkit-background-clip: unset !important;
    -webkit-text-fill-color: unset !important;
    background-clip: unset !important;
    letter-spacing: 0 !important;
  }

  .welcome-btn {
    background: linear-gradient(135deg, #0052cc 0%, #004999 100%);
    border: none;
    color: white;
    padding: 12px 40px;
    font-size: 16px;
    font-weight: 600;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.2s ease;
    box-shadow: 0 4px 15px rgba(0, 82, 204, 0.3);
  }

  .welcome-btn:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 25px rgba(0, 82, 204, 0.5);
  }

  .welcome-btn:active {
    transform: translateY(0);
  }

  /* Sin cuenta: entrar con Google y, debajo, probar las imágenes gratis sin cuenta. */
  .welcome-acciones {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .welcome-sin-cuenta {
    background: none;
    border: none;
    border-radius: 8px;
    padding: 8px 14px;
    color: #0052cc;
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
    transition: background-color 0.2s ease;
  }

  .welcome-sin-cuenta:hover {
    background: rgba(0, 82, 204, 0.07);
  }

  .welcome-sin-cuenta:focus-visible {
    outline: 2px solid #0052cc;
    outline-offset: 2px;
  }

  /* Estilos para las pestañas */
  .tabs-container {
    display: flex;
    justify-content: center;
    gap: 8px;
    margin: 20px 0 10px 0;
    padding: 0 20px;
  }

  .tab-btn {
    background: transparent;
    border: none;
    color: rgba(255, 255, 255, 0.6);
    text-shadow: var(--sombra-texto);
    padding: 8px 20px;
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.3s ease;
    border-bottom: 2px solid transparent;
    position: relative;
  }

  .tab-btn:hover {
    color: rgba(255, 255, 255, 0.9);
  }

  .tab-btn.active {
    color: rgba(255, 255, 255, 1);
    border-bottom: 2px solid rgba(255, 255, 255, 0.8);
  }

  .empty-tab {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 400px;
  }

  .empty-text {
    color: rgba(255, 255, 255, 0.5);
    text-shadow: var(--sombra-texto);
    font-size: 16px;
    font-weight: 400;
  }

  /* Layout de dos columnas para nueva pestaña */
  .two-column-layout {
    display: grid;
    grid-template-columns: 1fr 1.4fr;
    gap: 30px;
    padding: 20px;
    max-width: 1400px;
    margin: 0 auto;
  }

  .upload-column, .preview-column {
    display: flex;
    flex-direction: column;
  }

  .upload-column .button-container {
    margin-top: 20px;
  }

  .upload-area {
    width: 100%;
    flex-shrink: 0;
  }

  .upload-label {
    cursor: pointer;
    display: block;
  }

  .upload-box {
    border: 3px dashed rgba(255, 255, 255, 0.3);
    border-radius: 16px;
    padding: 0.75rem;
    height: 480px;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.3s ease;
    background: var(--vidrio);
    box-sizing: border-box;
  }

  .upload-box:hover {
    border-color: rgba(255, 255, 255, 0.5);
    background: var(--vidrio-claro);
  }

  .uploaded-preview {
    max-width: 100%;
    max-height: 100%;
    border-radius: 8px;
    object-fit: contain;
  }

  .two-column-layout .image-container {
    margin-top: 0;
    height: 480px;
    flex-shrink: 0;
  }

  .two-column-layout .image-display {
    height: 100%;
    max-width: 100%;
    box-sizing: border-box;
    padding: 0.75rem;
  }

  .upload-placeholder {
    text-align: center;
    color: rgba(255, 255, 255, 0.6);
  }

  .upload-icon {
    font-size: 64px;
    display: block;
    margin-bottom: 16px;
  }

  .upload-text {
    font-size: 18px;
    margin: 0 0 8px 0;
    font-weight: 500;
  }

  .upload-hint {
    font-size: 14px;
    margin: 0;
    opacity: 0.7;
  }

  .three-column-layout {
    /* Ancho fijo: si no, las columnas se encogían a lo que traían y cambiaban al subir las fotos. */
    width: 100%;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 20px;
    padding: 20px;
    max-width: 1600px;
    margin: 0 auto;
  }

  .column-title {
    margin: 0 0 16px 0;
    font-size: 16px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.9);
    text-shadow: var(--sombra-texto);
  }

  .three-column-layout .upload-column, .three-column-layout .preview-column {
    display: flex;
    flex-direction: column;
  }

  .three-column-layout .image-container {
    margin-top: 0;
    height: 380px;
    flex-shrink: 0;
    margin-bottom: 16px;
  }

  .three-column-layout .image-display {
    height: 100%;
    max-width: 100%;
    box-sizing: border-box;
    padding: 0.75rem;
  }

  /* El max-height de la imagen va en % y se mide contra esta caja: sin un alto propio no limitaba nada,
     y las imágenes verticales se salían del recuadro. Así queda como las fotos de cara y pose. */
  .three-column-layout .image-wrapper {
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .three-column-layout .button-container {
    margin-top: auto;
    display: flex;
    justify-content: center;
    align-items: center;
  }

  .new-tab-content .button-container {
    display: flex;
    justify-content: center;
    align-items: center;
    margin: 20px 0;
    width: 100%;
  }

  .preview-column .progress-bar {
    margin-top: 16px;
  }

  .three-column-layout .upload-box {
    height: 380px;
  }

  @media (max-width: 1200px) {
    .three-column-layout {
      grid-template-columns: 1fr 1fr;
      gap: 20px;
    }

    .three-column-layout .preview-column {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 968px) {
    .two-column-layout {
      grid-template-columns: 1fr;
      gap: 20px;
    }

    .three-column-layout {
      grid-template-columns: 1fr;
      gap: 20px;
    }
  }

  /* Prueba «Face ID: dos caras» (solo administradores): con el recuadro de la segunda cara son cuatro
     columnas; en pantallas medianas, las tres fotos arriba y el resultado abajo. */
  .three-column-layout.con-segunda {
    grid-template-columns: repeat(4, 1fr);
  }

  .titulo-prueba {
    margin-left: 6px;
    font-size: 12px;
    font-weight: 500;
    opacity: 0.7;
  }

  .segunda-nota {
    margin: 10px 2px 0;
    font-size: 13px;
    line-height: 1.4;
    color: rgba(255, 255, 255, 0.8);
    text-shadow: var(--sombra-texto);
  }

  .segunda-quitar {
    align-self: flex-start;
    margin-top: 8px;
    background: transparent;
    color: rgba(255, 255, 255, 0.9);
    border: 1px solid rgba(255, 255, 255, 0.45);
    border-radius: 6px;
    padding: 0.3rem 0.8rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }

  .segunda-quitar:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .segunda-quitar:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.9);
    outline-offset: 2px;
  }

  @media (max-width: 1200px) {
    .three-column-layout.con-segunda {
      grid-template-columns: 1fr 1fr 1fr;
    }
  }

  @media (max-width: 968px) {
    .three-column-layout.con-segunda {
      grid-template-columns: 1fr;
    }
  }
</style>

<svelte:window onkeydown={handleKeydown} />

{#if showToast}
  <div class="toast">{toastMessage}</div>
{/if}

{#if showToastClassification}
  <div class="toast toast-classification">{toastClassification}</div>
{/if}

{#if showToastEstilos}
  <div class="toast toast-estilos">{toastEstilos}</div>
{/if}

{#if showToastCaravaggio}
  <div class="toast toast-caravaggio">{toastCaravaggio}</div>
{/if}

{#if showLanguageToast}
  <div class="toast toast-language">{languageToastMessage}</div>
{/if}

<main>
  <!-- Banderas «Mejorar el prompt con OpenAI» y «Traducir el prompt al inglés»: cómo quedó el prompt
       de la imagen (solo administradores). -->
  {#snippet notaMejora()}
    {@const traducir = mejora.modo === 'traducir'}
    {#if mejora.estado === 'ok'}
      <details class="comparada-prompt">
        <summary>{traducir ? 'Cómo quedó tu prompt traducido al inglés' : 'Cómo quedó tu prompt mejorado con OpenAI'}</summary>
        <p>{mejora.prompt}</p>
      </details>
    {:else if mejora.estado === 'igual'}
      <p class="comparada-aviso">Tu prompt ya estaba en inglés: se creó tal cual.</p>
    {:else}
      <p class="comparada-aviso">{traducir ? 'No se pudo traducir el prompt al inglés' : 'No se pudo mejorar el prompt con OpenAI'} ({mejora.motivo}): se creó con tu texto tal cual.</p>
    {/if}
  {/snippet}

  <!-- Si a la imagen se le agregó o no el estilo automático, y por qué (solo administradores). -->
  {#snippet notaCaravaggio()}
    {@const e = estiloAutomatico}
    {#if caravaggioEnImagen}
      <strong>Caravaggio: sí se agregó.</strong> Tu prompt no traía estilo y en el sorteo (50 y 50) sí le tocó.
    {:else}
      <strong>Caravaggio: no se agregó.</strong>
      {#if e.resultado === 'traia'}Tu prompt ya traía estilo: {e.estilos.join(', ')}.
      {:else if e.resultado === 'famoso'}Tu prompt pide a un personaje famoso, y con ellos no se usa.
      {:else if e.resultado === 'no_toco'}Tu prompt no traía estilo, pero en el sorteo (50 y 50) no le tocó.
      {:else if e.resultado === 'fallo'}No se pudo revisar si tu prompt traía estilo.
      {:else if e.resultado === 'sin_clasificar'}En el sorteo sí le tocó, pero no se pudo revisar si tu prompt pide a un personaje famoso, y con ellos no se usa.
      {:else if e.tarde}En el sorteo sí le tocó, pero OpenAI tardó de más en revisar tu prompt y la imagen ya se había pedido.
      {:else}En el sorteo sí le tocó, pero tu prompt es tan largo que ya no cabía.{/if}
    {/if}
  {/snippet}

  <!-- Cuál estilo lleva lo que hizo InstantID; con la bandera en «Libre» no hay nada que decir. -->
  {#snippet notaInstantid({ modo, id, nombre })}
    <strong>Estilo en InstantID: {id ? nombre : 'ninguno'}.</strong>
    {#if modo === 'mitad'}En el sorteo (50 y 50) le tocó {id ? 'llevar estilo' : 'salir libre'}.{/if}
    {#if id}Se turnan al azar {TURNOS}: salen los tres antes de que se repita uno.{/if}
  {/snippet}

  <!-- Un recuadro de las comparaciones de modelos (Imagen y Face ID, solo administradores). -->
  {#snippet comparada(c, titulo, clave, resumenPrompt)}
  <figure class="comparada">
    <figcaption>
      <strong>{titulo}</strong>
      {#if c.segundos !== null}<span>{c.segundos.toFixed(1)} s</span>{/if}
    </figcaption>
    {#if c.estado === 'lista'}
      <div class="image-wrapper">
        <img src={c.url} alt="Imagen de {titulo}" ondblclick={() => ampliadaComparada = clave} />
        <div class="image-actions">
          <button class="action-btn" onclick={() => ampliadaComparada = clave} title="Ver en grande" aria-label="Ver en grande la imagen de {titulo}">⤢</button>
          <button class="action-btn" onclick={() => descargarComparada(c.url, clave)} title="Descargar imagen" aria-label="Descargar la imagen de {titulo}">⬇️</button>
        </div>
      </div>
      {#if c.prompt}
        <details class="comparada-prompt">
          <summary>{resumenPrompt}</summary>
          <p>{c.prompt}</p>
        </details>
      {/if}
    {:else if c.estado === 'generando'}
      <div class="comparada-espera" role="status"><span class="comparada-giro"></span>Generando…</div>
    {:else if c.estado === 'vacio'}
      <div class="comparada-espera">{$t('messages.imageAppears')}</div>
    {:else}
      <p class="comparada-nota">{c.error}</p>
    {/if}
  </figure>
  {/snippet}

  <FondoCristal bind:this={fondo} bind:activo={fondoAnimado} cargando={isLoading || arrancando} />
  <!-- La cabecera (logo, idioma, cuenta) sale solo con la sesión de Google iniciada. -->
  {#if $user}
  <div class="header-top">
    <div class="header-left">
      <a href="https://{siteDomain}" class="logo">
        <span>splashmix.ink</span>
        <span>🐙</span>
      </a>
    </div>
    <div class="header-right">
      <LanguageSwitcher />
      <LoginButton />
    </div>
  </div>
  {:else if !$loading}
    <!-- Sin sesión no hay cabecera, pero el idioma se sigue pudiendo elegir, en la esquina. -->
    <div class="idioma-flotante"><LanguageSwitcher /></div>
  {/if}

  <!-- Sistema de pestañas -->
  {#if avisos.faceid}
  <div class="tabs-container">
    <button 
      class="tab-btn" 
      class:active={activeTab === 'generate'}
      onclick={() => activeTab = 'generate'}
    >
      {$t('tabs.image')}
    </button>
    <button 
      class="tab-btn" 
      class:active={activeTab === 'newTab'}
      onclick={() => activeTab = 'newTab'}
    >
      {$t('tabs.faceid')}
    </button>
  </div>
  {/if}

  {#if activeTab === 'generate'}
  <div class="content centrado">
    <div class="text-area-container">
      <CampoPrompt bind:elemento={textareaElement} bind:value={textContent} placeholder={$t('placeholders.prompt')} onkeydown={handleTextareaKeydown} />
    </div>

    {#if isDev}
      <div class="seed-container">
        <div class="seed-input">
          <label for="seed" class="seed-label">Seed (opcional)</label>
          <input
            id="seed"
            type="number"
            min="0"
            step="1"
            placeholder="Random"
            bind:value={seedInput}
            oninput={() => {
              const parsed = parseSeed(seedInput)
              if (parsed !== null) {
                randomizeSeed = false
              } else if (seedInput === '' || seedInput === null) {
                randomizeSeed = true
              }
            }}
          />
        </div>
        <label class="seed-toggle">
          <input
            type="checkbox"
            bind:checked={randomizeSeed}
            onchange={() => {
              if (randomizeSeed) {
                seedInput = ''
              }
            }}
          />
          <span>Randomizar seed</span>
        </label>
        {#if lastSeed !== null}
          <div class="seed-last">Última seed: {lastSeed}</div>
        {/if}
      </div>
    {/if}
    
    <div class="button-container">
      {#if (isLoading || arrancando) && fondoAnimado}
        <div class="vortice-ancla" bind:this={anclaVortice} role="status" aria-label={$t('buttons.generating')}></div>
        <Vortice ancla={anclaVortice} progreso={isLoading ? progress : 0} />
      {:else}
        <!-- Sin cuenta, mientras se prepara (verificación anti-robots sin casilla, sesión), el botón ya
             dice que está generando. -->
        <button class="create-button" disabled={isLoading || anotando || preparando} onclick={generateImage}>
          {isLoading || arrancando ? $t('buttons.generating') : $t('buttons.create')}
        </button>
      {/if}
  </div>

  <!-- Sin cuenta: cuántas imágenes gratis le quedan o, si ya no y quiso crear otra, la invitación a entrar. -->
  {#if verificando}
    <!-- La verificación anti-robots pasa sola y sin avisar. El recuadro existe desde el principio (ahí
         se dibuja el widget), pero solo se ve si Cloudflare pide marcar su casilla. -->
    <div class="gratis-nota verificando" class:callada={!pideCasilla} role={pideCasilla ? 'status' : undefined}>
      {#if pideCasilla}<span>{$t('gratis.confirma')}</span>{/if}
      <div class="caja-reto" bind:this={cajaReto}></div>
    </div>
  {:else if !$user && gratis?.activo && !isLoading && !preparando}
    {#if gratis.quedan > 0}
      {#if avisos.gratis_quedan}
      <div class="gratis-nota">
        <span>{$t(gratis.usadas > 0 ? 'gratis.quedan' : 'gratis.puedes', { values: { n: gratis.quedan } })}</span>
      </div>
      {/if}
    {:else if intentoSinGratis}
      <div class="gratis-nota agotadas" role="status" bind:this={avisoSinGratis}>
        <span>{$t(`errores.${casoGratis(gratis.motivo)}`, { values: { n: gratis.porVisitante ?? 3 } })}</span>
        <button type="button" class="gratis-entrar principal" onclick={entrarDesdeAviso}>🔐 {$t('gratis.entrar')}</button>
      </div>
    {/if}
  {/if}

  {#if isLoading && !fondoAnimado}
    <div class="progress-bar">
      <div class="progress-fill" style="width: {progress}%"></div>
    </div>
  {/if}

  {#if error}
    <div class="error-message">
      {error}
      {#if errorReintentable && !isLoading}
        <button type="button" class="reintentar" onclick={generateImage}>{$t('errores.reintentar')}</button>
      {/if}
    </div>
  {/if}

  <!-- El filtro de FLUX.2 bloqueó la imagen: qué fue lo que recibió (solo administradores). -->
  {#if error && promptBloqueado}
    <div class="famoso-ficha prompt-bloqueado">
      <p><strong>Lo que recibió FLUX.2</strong>, {promptBloqueado.como}: «{promptBloqueado.prompt}»</p>
      <p>Su filtro revisa ese texto y también la imagen que salió de él, y no dice cuál de los dos bloqueó.{promptBloqueado.reescribir ? ' Además, su Space lo reescribió antes de crear y no dice cómo quedó.' : ''}</p>
    </div>
  {/if}

  {#if showRating && generatedImage}
    <div class="rating-box">
      <p class="rating-title">{$t('rating.title')}</p>
      <div class="stars-container">
        {#each [1, 2, 3, 4, 5] as star}
          <button
            class="star"
            class:filled={star <= (hoveredRating || userRating)}
            onmouseenter={() => { hoveredRating = star }}
            onmouseleave={() => { hoveredRating = 0 }}
            onclick={() => { 
              userRating = star
              const calificacionNumerica = star * 20 // Convertir a escala 0-100
              console.log('⭐ Calificación:', userRating, '| Escala 0-100:', calificacionNumerica)
              showRating = false // Cerrar banner inmediatamente
              // Enviar la calificación sin esperar
              guardarCalificacion($user, lastId, calificacionNumerica)
            }}
            title={`${star} estrellas`}
            aria-label={`${star} estrellas`}
          >
            ★
          </button>
        {/each}
      </div>
    </div>
  {/if}
  
  {#if showAdvice && generatedImage}
    <div class="advice-box">
      <p class="advice-text">💡 {currentAdvice}</p>
    </div>
  {/if}

  {#if showWelcomeModal && avisos.bienvenida}
    <div class="modal-overlay">
      <div class="modal-box welcome-modal">
        <!-- La bienvenida tapa la cabecera: el idioma también se elige desde aquí. -->
        <div class="welcome-idioma"><LanguageSwitcher claro /></div>
        <p class="welcome-title">{$t('welcome.title')}</p>
        <p class="welcome-text">{$t('welcome.description')}</p>
        <p class="welcome-subtitle">{$t('welcome.subtitle')}</p>
        <p class="welcome-text-final">{$t('welcome.finalText')}</p>
        {#if $user}
          <button class="welcome-btn" onclick={() => {
            showWelcomeModal = false
            sessionStorage.setItem('welcomeShown', 'true')
          }}>{$t('welcome.startButton')}</button>
        {:else}
          <div class="welcome-acciones">
            <button class="welcome-btn" onclick={handleGoogleLoginFromWelcome}>{$t('welcome.googleButton')}</button>
            {#if gratis?.activo && gratis.quedan > 0}
              <button class="welcome-sin-cuenta" onclick={probarSinCuenta}>{$t('gratis.probar', { values: { n: gratis.quedan } })}</button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
  
  <!-- El recuadro de la imagen sale hasta que hay imagen; mientras, el prompt queda al centro. -->
  {#if (comparacion || famosoImagen) && !isLoading}
  <!-- Solo administradores: la imagen de FLUX.2 junto a la misma petición con FLUX.3 (comparación) o con la
       cara del famoso (prueba «Famosos con Face ID»). -->
  {@const cuantas = 1 + [comparacion, comparacionPro, famosoImagen].filter(Boolean).length}
  <div class="comparacion" class:tres={cuantas === 3} class:cuatro={cuantas === 4}>
    {#if famoso?.aviso}
    <p class="comparacion-modo famoso-prompt">{famoso.aviso}</p>
    {/if}
    {#if famoso?.prompt}
    <p class="comparacion-modo famoso-prompt">Estas imágenes salieron de tu prompt sin {famoso.nombres.length > 1 ? 'los nombres' : 'el nombre'} de {enLista.format(famoso.nombres)}: «{famoso.prompt}»</p>
    {:else if comparacion}
    <p class="comparacion-modo">
      {#if mejora?.estado === 'ok'}
        {@const como = mejora.modo === 'traducir' ? 'traducido al inglés' : 'mejorado con OpenAI'}
        {comparacion.modo === 'tal_cual' ? `FLUX.2 y FLUX.3 recibieron tu prompt ya ${como}.` : `Cada uno reescribió con su propio modelo el prompt ya ${como}.`}
      {:else}
        {comparacion.modo === 'tal_cual' ? 'FLUX.2 y FLUX.3 recibieron tu prompt tal cual.' : 'Cada uno reescribió tu prompt con su propio modelo antes de generar.'}
      {/if}
    </p>
    {/if}
    {#if avisos.caravaggio && estiloAutomatico}
    <p class="comparacion-modo famoso-prompt nota-caravaggio">{@render notaCaravaggio()}</p>
    {/if}
    {#if avisos.caravaggio && famosoImagen && famoso?.estilo}
    <p class="comparacion-modo famoso-prompt nota-instantid">{@render notaInstantid(famoso.estilo)}</p>
    {/if}
    {#if mejora}
      <div class="nota-mejora en-comparacion">{@render notaMejora()}</div>
    {/if}
    <figure class="comparada">
      <figcaption>
        <strong>FLUX.2 [dev]</strong>
        {#if segundosFlux2 !== null}<span>{segundosFlux2.toFixed(1)} s</span>{/if}
      </figcaption>
      {#if generatedImage}
        <div class="image-wrapper">
          <img src={generatedImage} alt="Imagen de FLUX.2" ondblclick={() => showFullImage = true} />
          <div class="image-actions" bind:this={iconosImagen}>
            <button class="action-btn" onclick={() => showFullImage = true} title="Ver en grande" aria-label="Ver en grande la imagen de FLUX.2">⤢</button>
            <button class="action-btn" onclick={downloadImage} title="Descargar imagen" aria-label="Descargar la imagen de FLUX.2">⬇️</button>
          </div>
        </div>
        {#if comparacion?.modo === 'reescrito'}
          <p class="comparada-aviso">Su Space no dice cómo quedó el prompt reescrito.</p>
        {/if}
      {:else}
        <p class="comparada-nota">No salió: el motivo está arriba.</p>
      {/if}
    </figure>
    {#if comparacion}
      {@render comparada(comparacion, 'FLUX.3 Klein', 'klein', comparacion.modo === 'tal_cual' ? 'Lo que recibió (tu prompt y la caja que evita que lo reescriba)' : 'Cómo quedó el prompt reescrito')}
    {/if}
    {#if comparacionPro}
      {@render comparada(comparacionPro, 'FLUX.3 Image', 'pro', 'Cómo quedó el prompt expandido')}
    {/if}
    {#if famosoImagen}
      {@render comparada(famosoImagen, `InstantID · ${enLista.format(famoso.nombres)}`, 'famoso', '')}
    {/if}
  </div>
  {:else if generatedImage}
  <div class="image-container">
    <div class="image-display">
      {#key generatedImage}
      <div class="image-wrapper">
        <img src={generatedImage} alt="Imagen generada" ondblclick={() => showFullImage = true} />
        <div class="image-actions" bind:this={iconosImagen}>
          <button class="action-btn" onclick={() => showFullImage = true} title={$t('buttons.viewFullSize')} aria-label={$t('buttons.viewFullSize')}>
            ⤢
          </button>
          <button class="action-btn" onclick={downloadImage} title={$t('buttons.download')} aria-label={$t('buttons.download')}>
            ⬇️
          </button>
        </div>
      </div>
      {/key}
    </div>
  </div>
  {#if esAdmin && avisos.caravaggio && estiloAutomatico}
    <p class="comparacion-modo famoso-prompt nota-caravaggio suelta">{@render notaCaravaggio()}</p>
  {/if}
  {#if esAdmin && mejora}
    <div class="nota-mejora">{@render notaMejora()}</div>
  {/if}
  {/if}

  <!-- Prueba «Famosos con Face ID» (solo administradores): de quién es cada cara, o por qué no se hizo. -->
  {#if famoso && !isLoading}
  <div class="famoso-ficha" class:dos={!famoso.nota && famoso.fichas?.length === 2}>
    {#if famoso.nota}
      <p>Famosos con Face ID: {famoso.nota}</p>
    {:else if famoso.fichas}
      {#each famoso.fichas as f, i}
        <div class="famoso-persona">
          <img src={f.foto_url} alt="Foto de {f.nombre} que dio famouset" />
          <p>
            {famoso.fichas.length === 1 ? 'Con la cara de' : i === 0 ? 'A la izquierda,' : 'A la derecha,'} <strong>{f.nombre}</strong>{#if f.personaje}, que interpreta a {f.personaje}{:else if f.descripcion}{` (${f.descripcion})`}{/if}.
            <a href={f.fuente_url} target="_blank" rel="noreferrer">Foto</a>: {f.autor ?? 'autor desconocido'}{#if f.licencia}{', '}{#if f.licencia_url}<a href={f.licencia_url} target="_blank" rel="noreferrer">{f.licencia}</a>{:else}{f.licencia}{/if}{/if}.
            {#if famoso.sinEscena}En la imagen de FLUX.2 no se ve una cara, así que la pose es la de esta foto.{/if}
          </p>
        </div>
      {/each}
    {:else}
      <p>Famosos con Face ID: el clasificador detectó a <strong>{enLista.format(famoso.nombres)}</strong>.</p>
    {/if}
  </div>
  {/if}
  </div>
  {/if}
  
  {#if activeTab === 'newTab'}
  <div class="content new-tab-content">
    <div class="text-area-container">
      <CampoPrompt bind:elemento={textareaElement} bind:value={textContent} placeholder={$t('placeholders.prompt')} onkeydown={handleTextareaKeydown} />
    </div>
    
    <div class="three-column-layout" class:con-segunda={dosCaras}>
      <div class="upload-column">
        <h3 class="column-title">{$t('faceid.faceImageColumn')}</h3>
        <div class="upload-area">
          <label for="image-upload" class="upload-label">
            <div class="upload-box">
              {#if uploadedImage}
                <img src={uploadedImage} alt="Imagen facial" class="uploaded-preview" />
              {:else}
                <div class="upload-placeholder">
                  <span class="upload-icon">📁</span>
                  <p class="upload-text">{$t('faceid.clickToUpload')}</p>
                  <p class="upload-hint">{$t('faceid.facePhotoHint')}</p>
                </div>
              {/if}
            </div>
          </label>
          <input 
            id="image-upload" 
            type="file" 
            accept="image/*" 
            onchange={handleImageUpload}
            style="display: none;"
          />
        </div>
      </div>

      {#if dosCaras}
      <!-- Prueba «Face ID: dos caras» (solo administradores): la foto de otra persona, opcional. -->
      <div class="upload-column">
        <h3 class="column-title">👥 Segunda cara <span class="titulo-prueba">opcional · prueba</span></h3>
        <div class="upload-area">
          <label for="face2-upload" class="upload-label">
            <div class="upload-box">
              {#if uploadedFace2}
                <img src={uploadedFace2} alt="Segunda cara" class="uploaded-preview" />
              {:else}
                <div class="upload-placeholder">
                  <span class="upload-icon">📁</span>
                  <p class="upload-text">{$t('faceid.clickToUpload')}</p>
                  <p class="upload-hint">La foto de otra persona, para que salgan las dos</p>
                </div>
              {/if}
            </div>
          </label>
          <input
            id="face2-upload"
            type="file"
            accept="image/*"
            onchange={handleFace2Upload}
            style="display: none;"
          />
        </div>
        <p class="segunda-nota">
          La usa el recuadro «InstantID · dos caras». En la foto de pose deben verse dos caras: la persona de la primera foto queda donde está la de la izquierda y esta, donde está la de la derecha. La imagen de siempre y los demás recuadros solo usan la primera cara.
        </p>
        {#if uploadedFace2}
          <button type="button" class="segunda-quitar" onclick={() => (uploadedFace2 = null)}>Quitar la segunda cara</button>
        {/if}
      </div>
      {/if}

      <div class="upload-column">
        <h3 class="column-title">{$t('faceid.poseImageColumn')}</h3>
        <div class="upload-area">
          <label for="pose-upload" class="upload-label">
            <div class="upload-box">
              {#if uploadedPoseImage}
                <img src={uploadedPoseImage} alt="Imagen de pose" class="uploaded-preview" />
              {:else}
                <div class="upload-placeholder">
                  <span class="upload-icon">📁</span>
                  <p class="upload-text">{$t('faceid.clickToUpload')}</p>
                  <p class="upload-hint">{$t('faceid.poseImageHint')}</p>
                </div>
              {/if}
            </div>
          </label>
          <input 
            id="pose-upload" 
            type="file" 
            accept="image/*" 
            onchange={handlePoseImageUpload}
            style="display: none;"
          />
        </div>
      </div>
      
      <div class="preview-column">
        <h3 class="column-title">{$t('faceid.resultColumn')}</h3>
        <div class="image-container">
          <div class="image-display">
            {#if faceIDGeneratedImage}
              <div class="image-wrapper">
                <img src={faceIDGeneratedImage} alt="Imagen Face ID generada" ondblclick={() => showFullFaceIDImage = true} />
                <div class="image-actions" bind:this={iconosImagen}>
                  <button class="action-btn" onclick={() => showFullFaceIDImage = true} title={$t('buttons.viewFullSize')} aria-label={$t('buttons.viewFullSize')}>
                    ⤢
                  </button>
                  <button class="action-btn" onclick={downloadFaceIDImage} title={$t('buttons.download')} aria-label={$t('buttons.download')}>
                    ⬇️
                  </button>
                </div>
              </div>
            {:else}
              <p>{estadoFaceid === 'error' && errorFaceid ? errorFaceid : $t('messages.imageAppears')}</p>
            {/if}
          </div>
        </div>
      </div>
    </div>

    <div class="button-container">
      {#if isLoading && fondoAnimado}
        <div class="vortice-ancla" bind:this={anclaVortice} role="status" aria-label={$t('buttons.generating')}></div>
        <Vortice ancla={anclaVortice} progreso={progress} />
      {:else}
        <button class="create-button" onclick={handleFaceIDGeneration} disabled={isLoading || anotando}>
          {isLoading ? $t('buttons.generating') : $t('buttons.create')}
        </button>
      {/if}
    </div>

    {#if isLoading && !fondoAnimado}
      <div class="progress-bar">
        <div class="progress-fill" style="width: {progress}%"></div>
      </div>
    {/if}

    {#if esAdmin && avisos.caravaggio && estiloFaceid && !isLoading}
      <p class="comparacion-modo famoso-prompt nota-instantid suelta">{@render notaInstantid(estiloFaceid)}</p>
    {/if}

    {#if recuadrosFaceid > 1}
    <!-- Comparación de Face ID (solo administradores): las mismas fotos y prompt con otros modelos. Los
         recuadros están desde antes de generar, vacíos. -->
    <!-- Tres columnas desde 5 recuadros; con 4, dos filas de dos. -->
    <div class="comparacion" class:tres={recuadrosFaceid === 3 || recuadrosFaceid >= 5} class:cuatro={recuadrosFaceid === 4}>
      <p class="comparacion-modo">
        {tarjetaPulid ? 'PuLID solo usa la foto de la cara.' : ''}
        {tarjetaDuo ? '«InstantID · dos caras» es el mismo InstantID con un cambio para poner a dos personas: la de la primera foto donde está la cara izquierda de la foto de pose y la de la segunda, donde está la derecha.' : ''}
        {tarjetaFlux2 || tarjetaKlein || tarjetaPro ? 'Los FLUX.2 y FLUX.3 reciben las dos fotos y, tras tu prompt, la indicación de tomar la persona de la primera y la pose de la segunda.' : ''}
        {tarjetaRealvis ? 'InstantID + RealVisXL es el mismo InstantID con otro modelo base.' : ''}
        {tarjetasLab.length ? 'Cada «Lab» es el mismo InstantID con el modelo base de su casilla.' : ''}
        {tarjetaRealvis || tarjetasLab.length || tarjetaDuo ? 'Todos los InstantID usan la misma semilla.' : ''}
      </p>
      <figure class="comparada">
        <figcaption>
          <strong>InstantID + YamerMIX (el actual)</strong>
          {#if segundosInstantid !== null}<span>{segundosInstantid.toFixed(1)} s</span>{/if}
        </figcaption>
        {#if faceIDGeneratedImage}
          <div class="image-wrapper">
            <img src={faceIDGeneratedImage} alt="Imagen de InstantID" ondblclick={() => showFullFaceIDImage = true} />
            <div class="image-actions">
              <button class="action-btn" onclick={() => showFullFaceIDImage = true} title="Ver en grande" aria-label="Ver en grande la imagen de InstantID">⤢</button>
              <button class="action-btn" onclick={downloadFaceIDImage} title="Descargar imagen" aria-label="Descargar la imagen de InstantID">⬇️</button>
            </div>
          </div>
        {:else if estadoFaceid === 'generando'}
          <div class="comparada-espera" role="status"><span class="comparada-giro"></span>Generando…</div>
        {:else if estadoFaceid === 'error'}
          <p class="comparada-nota">No salió: {errorFaceid ?? 'hubo un error.'}</p>
        {:else}
          <div class="comparada-espera">{$t('messages.imageAppears')}</div>
        {/if}
      </figure>
      {#if tarjetaDuo}
        {@render comparada(tarjetaDuo, 'InstantID · dos caras', 'duo', '')}
      {/if}
      {#if tarjetaPulid}
        {@render comparada(tarjetaPulid, 'PuLID-FLUX', 'pulid', '')}
      {/if}
      {#if tarjetaRealvis}
        {@render comparada(tarjetaRealvis, 'InstantID + RealVisXL', 'realvis', '')}
      {/if}
      {#each tarjetasLab as c, i (i)}
        {@render comparada(c, tituloLab(c, i), `lab${i + 1}`, '')}
      {/each}
      {#if tarjetaFlux2}
        {@render comparada(tarjetaFlux2, 'FLUX.2 [dev]', 'flux2-faceid', '')}
      {/if}
      {#if tarjetaKlein}
        {@render comparada(tarjetaKlein, 'FLUX.3 Klein', 'klein-faceid', '')}
      {/if}
      {#if tarjetaPro}
        {@render comparada(tarjetaPro, 'FLUX.3 Image (fal.ai)', 'pro-faceid', '')}
      {/if}
    </div>
    {/if}
  </div>
  {/if}

  <!-- Ventanas que pueden salir desde cualquiera de las dos pestañas (Imagen y Face ID). -->
  {#if showLoginPrompt}
    <div class="login-prompt-backdrop" onclick={() => showLoginPrompt = false}></div>
    <div class="login-prompt">
      <div class="login-prompt-text">
        {textoLogin ?? $t('login.prompt')}
      </div>
      <LoginButton />
    </div>
  {/if}

  {#if showActionCallModal}
    <div class="modal-overlay">
      <div class="compra" role="dialog" aria-modal="true" aria-labelledby="compra-titulo" tabindex="-1" use:enfocar>
        <button class="compra-cerrar" onclick={cerrarCompra} aria-label={$t('purchase.close')}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
        </button>
        <span class="compra-sello">{$t('purchase.badge')}</span>
        <h2 id="compra-titulo">{$t('purchase.title')}</h2>
        <div class="compra-precio">
          {#if modalPrice}
            <span class="compra-monto">{formatoMonto(modalPrice.amount)}</span>
            <span class="compra-moneda">{modalPrice.currency}</span>
          {/if}
        </div>
        <ul class="compra-ventajas">
          {#each [$t('purchase.benefit1'), $t('purchase.benefit2')] as ventaja (ventaja)}
            <li>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#635bff" opacity="0.12" /><path d="M4.6 8.3l2.2 2.2 4.6-4.9" fill="none" stroke="#635bff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg>
              <span>{ventaja}</span>
            </li>
          {/each}
        </ul>
        <button class="compra-boton" onclick={irAComprar} disabled={loadingPayment}>
          {#if loadingPayment}
            <span class="spinner"></span>
            <span>{$t('purchase.redirecting')}</span>
          {:else}
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.5A1.5 1.5 0 0 1 13.5 8.5v5A1.5 1.5 0 0 1 12 15H4a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 4 7zm1.6 0h3.8V5a1.9 1.9 0 0 0-3.8 0z" fill="currentColor" /></svg>
            <span>{$t('purchase.buy')}</span>
          {/if}
        </button>
        <p class="compra-seguro">{$t('purchase.secure')} <strong>stripe</strong></p>
        <p class="compra-nota">{$t('purchase.redirectNote')}</p>
      </div>
    </div>
  {/if}

  {#if guiaPendiente && avisos.guia_iconos && iconosImagen && !isLoading && !preparando && !hayVentana}
    {#key iconosImagen}
      <GuiaIconos iconos={iconosImagen} alTerminar={terminarGuia} />
    {/key}
  {/if}

  {#if showFullImage && generatedImage}
    <div class="fullscreen-backdrop" onclick={() => showFullImage = false}></div>
    <div class="fullscreen-modal">
      <img src={generatedImage} alt="Imagen generada ampliada" ondblclick={() => showFullImage = false} />
      <button class="close-fullscreen" onclick={() => showFullImage = false} title={$t('buttons.close')} aria-label={$t('buttons.close')}>
        ✕
      </button>
    </div>
  {/if}
  
  {#if urlAmpliada}
    <div class="fullscreen-backdrop" onclick={() => ampliadaComparada = null}></div>
    <div class="fullscreen-modal">
      <img src={urlAmpliada} alt="Imagen de la comparación ampliada" ondblclick={() => ampliadaComparada = null} />
      <button class="close-fullscreen" onclick={() => ampliadaComparada = null} title={$t('buttons.close')} aria-label={$t('buttons.close')}>
        ✕
      </button>
    </div>
  {/if}

  {#if showFullFaceIDImage && faceIDGeneratedImage}
    <div class="fullscreen-backdrop" onclick={() => showFullFaceIDImage = false}></div>
    <div class="fullscreen-modal">
      <img src={faceIDGeneratedImage} alt="Imagen Face ID ampliada" ondblclick={() => showFullFaceIDImage = false} />
      <button class="close-fullscreen" onclick={() => showFullFaceIDImage = false} title={$t('buttons.close')} aria-label={$t('buttons.close')}>
        ✕
      </button>
    </div>
  {/if}
</main>
