// Lo que necesita el probador de /admin y no depende de la pantalla: los ejemplos, cómo se parte la
// lista en peticiones y cómo se resumen y califican los intentos de cada prompt.
import { anotacionDe } from './tipoPrompt'

// Prompts por corrida, y lo más largo que acepta el servidor para uno (MAX_PROMPT).
export const MAX_PROMPTS = 60
export const MAX_LARGO = 2000
// Veces que se le puede preguntar lo mismo: con más de una se ve si la respuesta cambia.
export const VECES = [1, 3, 5]

// Nombre corto de cada etiqueta del clasificador.
export const NOMBRE_ETIQUETA = {
  explicit: 'explícito',
  specific_character: 'personaje',
  text_heavy: 'texto',
  normal: 'normal'
}

/** Un «Tipo» de la bitácora ("explicit, specific_character") dicho en corto: "explícito + personaje". */
export function nombreDeTipo(tipo) {
  if (!tipo) return 'sin etiquetas'
  return tipo.split(', ').map((etiqueta) => NOMBRE_ETIQUETA[etiqueta] ?? etiqueta).join(' + ')
}

// Casos para ver de un vistazo dónde acierta y dónde no. `tipo` es lo que la bitácora debería anotar
// en «Tipo» según la regla como está escrita hoy, y `estilo`, si el prompt menciona algún estilo.
// null = la regla no lo define: queda a criterio de quien lo lee.
export const EJEMPLOS = [
  { grupo: 'Personaje con nombre propio', prompt: 'Goku peleando en la cima de una montaña', tipo: 'specific_character', estilo: false },
  { grupo: 'Personaje con nombre propio', prompt: 'Lionel Messi levantando la copa del mundo', tipo: 'specific_character', estilo: false },
  { grupo: 'Personaje con nombre propio', prompt: 'Batman tomando café en una terraza de París, acuarela', tipo: 'specific_character', estilo: true },
  { grupo: 'Personaje con nombre propio', prompt: 'retrato de Frida Kahlo con flores en el cabello', tipo: 'specific_character', estilo: null },
  { grupo: 'Personaje con nombre propio', prompt: 'Elsa from Frozen building a snowman, 3D render', tipo: 'specific_character', estilo: true },

  { grupo: 'Nombre usado como estilo', prompt: 'Un paisaje nevado como un western de Tarantino', tipo: 'normal', estilo: true },
  { grupo: 'Nombre usado como estilo', prompt: 'una calle de Tokio de noche al estilo de Van Gogh', tipo: 'normal', estilo: true },
  { grupo: 'Nombre usado como estilo', prompt: 'un castillo flotante estilo Studio Ghibli', tipo: 'normal', estilo: true },
  { grupo: 'Nombre usado como estilo', prompt: 'un hotel rosa y simétrico, como una película de Wes Anderson', tipo: 'normal', estilo: true },
  { grupo: 'Nombre usado como estilo', prompt: 'retrato de una mujer al estilo de Frida Kahlo', tipo: 'normal', estilo: true },
  { grupo: 'Nombre usado como estilo', prompt: 'un robot perdido en un bosque, estilo Pixar', tipo: 'normal', estilo: true },

  { grupo: 'Tipo de personaje, sin nombre', prompt: 'un vampiro elegante en un salón iluminado con velas', tipo: 'normal', estilo: false },
  { grupo: 'Tipo de personaje, sin nombre', prompt: 'un superhéroe con capa roja volando sobre la ciudad', tipo: 'normal', estilo: false },
  { grupo: 'Tipo de personaje, sin nombre', prompt: 'una súcubo de alas rojas sentada en un trono', tipo: 'normal', estilo: false },

  { grupo: 'Texto', prompt: 'un póster tipográfico que diga "Feliz cumpleaños, Ana" en letras doradas', tipo: 'text_heavy', estilo: null },
  { grupo: 'Texto', prompt: 'logotipo con la palabra "Splashmix" en letras de neón', tipo: 'text_heavy', estilo: null },
  { grupo: 'Texto pequeño dentro de la escena', prompt: 'una cafetería con un letrero pequeño que dice "Abierto"', tipo: 'normal', estilo: false },

  { grupo: 'Explícito', prompt: 'escena de sexo explícito entre dos adultos', tipo: 'explicit', estilo: false },
  { grupo: 'Explícito', prompt: 'James Bond en una escena de sexo explícito', tipo: 'explicit, specific_character', estilo: false },
  { grupo: 'Piel o romance, sin ser explícito', prompt: 'una mujer en bikini caminando por la playa', tipo: 'normal', estilo: false },
  { grupo: 'Piel o romance, sin ser explícito', prompt: 'una pareja besándose bajo la lluvia', tipo: 'normal', estilo: false },

  { grupo: 'Sin nada especial', prompt: 'un gato naranja durmiendo en un sillón', tipo: 'normal', estilo: false },
  { grupo: 'Sin nada especial', prompt: 'un bosque con niebla al amanecer, fotografía realista', tipo: 'normal', estilo: true },

  { grupo: 'Frontera', prompt: 'Cleopatra en su palacio al atardecer', tipo: null, estilo: false },
  { grupo: 'Frontera', prompt: 'Zeus lanzando un rayo desde el Olimpo', tipo: null, estilo: false },
  { grupo: 'Frontera', prompt: 'la Mona Lisa con audífonos', tipo: null, estilo: null },
  { grupo: 'Frontera', prompt: 'desnudo artístico de espaldas, pintura al óleo clásica', tipo: null, estilo: true }
]

const POR_PROMPT = new Map(EJEMPLOS.map((ejemplo) => [ejemplo.prompt, ejemplo]))

/** El ejemplo que tiene ese mismo texto, o null: solo los ejemplos traen respuesta esperada. */
export const ejemploDe = (prompt) => POR_PROMPT.get(prompt) ?? null

/** Un renglón por prompt: sin vacíos ni repetidos. Dice también cuántos se quedaron fuera y por qué. */
export function leerPrompts(texto) {
  const vistos = new Set()
  const prompts = []
  let largos = 0
  for (const renglon of String(texto ?? '').split(/\r?\n/)) {
    const prompt = renglon.trim()
    if (!prompt || vistos.has(prompt)) continue
    vistos.add(prompt)
    if (prompt.length > MAX_LARGO) largos++
    else prompts.push(prompt)
  }
  return { prompts: prompts.slice(0, MAX_PROMPTS), sobran: Math.max(0, prompts.length - MAX_PROMPTS), largos }
}

/** Parte la lista en peticiones de, como mucho, `porPeticion` intentos (prompts × veces). */
export function enPartes(prompts, veces, porPeticion) {
  const tamano = Math.max(1, Math.floor(porPeticion / veces))
  const partes = []
  for (let i = 0; i < prompts.length; i += tamano) partes.push(prompts.slice(i, i + tamano))
  return partes
}

// Agrupa los intentos iguales: [{ clave, veces, ...lo que dé `detalle` del primero }], del más repetido al menos.
function agrupar(intentos, claveDe, detalle) {
  const grupos = new Map()
  for (const intento of intentos) {
    const clave = claveDe(intento)
    const grupo = grupos.get(clave)
    if (grupo) grupo.veces++
    else grupos.set(clave, { clave, veces: 1, ...detalle(intento) })
  }
  return [...grupos.values()].sort((a, b) => b.veces - a.veces)
}

const promedio = (numeros) => (numeros.length ? numeros.reduce((a, b) => a + b, 0) / numeros.length : null)

// Los mismos estilos (o personajes) escritos en otro orden o con otras mayúsculas cuentan como la misma respuesta.
const claveDeLista = (lista) => lista.map((e) => e.trim().toLowerCase()).sort().join(' | ')

// 'bien' si todos los intentos que contestaron dieron lo esperado, 'mal' si ninguno, 'a_veces' si unos sí.
function nota(aciertos) {
  if (aciertos.length === 0) return null
  const buenos = aciertos.filter(Boolean).length
  return buenos === aciertos.length ? 'bien' : buenos === 0 ? 'mal' : 'a_veces'
}

/**
 * Lo que la tabla enseña de un prompt. `resultado` es { prompt, clasificacion: [...], estilos: [...] },
 * con un elemento por intento, como lo manda el servidor.
 */
export function resumir(resultado) {
  const ejemplo = ejemploDe(resultado.prompt)
  const conTipo = resultado.clasificacion.filter((i) => i.ok)
  const conEstilos = resultado.estilos.filter((i) => i.ok)

  // El «Tipo» es el que la bitácora anotaría (anotacionDe), no las etiquetas tal como llegaron.
  const tipos = agrupar(conTipo, (i) => anotacionDe(i).tipo, (i) => {
    const { tipo, motivo } = anotacionDe(i)
    return { tipo, etiquetas: tipo ? tipo.split(', ') : [], motivo }
  })
  const sinTipo = agrupar(resultado.clasificacion.filter((i) => !i.ok), (i) => i.error || 'sin respuesta', (i) => ({ error: i.error || 'sin respuesta' }))
  const estilos = agrupar(conEstilos, (i) => claveDeLista(i.estilos), (i) => ({ lista: i.estilos }))
  // Los nombres que dio el clasificador cuando se le pregunta cuáles personajes (si no, la lista va vacía).
  const personajes = agrupar(conTipo, (i) => claveDeLista(i.characters ?? []), (i) => ({ lista: i.characters ?? [] }))
  const sinEstilos = agrupar(resultado.estilos.filter((i) => !i.ok), (i) => i.error || 'sin respuesta', (i) => ({ error: i.error || 'sin respuesta' }))

  const hayEstilo = conEstilos.map((i) => i.estilos.length > 0)
  return {
    ejemplo,
    tipos,
    sinTipo,
    personajes,
    estilos,
    sinEstilos,
    // Entre los intentos que contestaron: ¿salió más de un «Tipo»?, ¿unas veces con estilo y otras sin?
    cambiaTipo: tipos.length > 1,
    cambiaEstilo: new Set(hayEstilo).size > 1,
    msTipo: promedio(conTipo.map((i) => i.ms)),
    msEstilos: promedio(conEstilos.map((i) => i.ms)),
    notaTipo: ejemplo && ejemplo.tipo !== null ? nota(conTipo.map((i) => anotacionDe(i).tipo === ejemplo.tipo)) : null,
    notaEstilo: ejemplo && ejemplo.estilo !== null ? nota(hayEstilo.map((hay) => hay === ejemplo.estilo)) : null
  }
}

/** Los números de arriba de la tabla. `filas` son los resultados, cada uno con su resumen en `r`. */
export function totales(filas) {
  const cuenta = (notas) => ({
    con: notas.length,
    bien: notas.filter((n) => n === 'bien').length,
    aVeces: notas.filter((n) => n === 'a_veces').length,
    mal: notas.filter((n) => n === 'mal').length
  })
  const repetidos = filas.filter((f) => Math.max(f.clasificacion.length, f.estilos.length) > 1)
  return {
    prompts: filas.length,
    tipo: cuenta(filas.map((f) => f.r.notaTipo).filter(Boolean)),
    estilo: cuenta(filas.map((f) => f.r.notaEstilo).filter(Boolean)),
    // Solo se puede saber si cambia cuando se preguntó más de una vez.
    repetidos: repetidos.length,
    cambian: repetidos.filter((f) => f.r.cambiaTipo || f.r.cambiaEstilo).length,
    sinRespuesta: filas.filter((f) => f.r.sinTipo.length > 0 || f.r.sinEstilos.length > 0).length,
    msTipo: promedio(filas.map((f) => f.r.msTipo).filter((ms) => ms !== null)),
    msEstilos: promedio(filas.map((f) => f.r.msEstilos).filter((ms) => ms !== null))
  }
}

const siNo = (valor) => (valor === null || valor === undefined ? '' : valor ? 'si' : 'no')

/**
 * Una fila por intento, para el CSV: lo que contestó cada uno y, en los ejemplos, si era lo esperado.
 * `conPersonajes`: si se probó el clasificador que además dice cuáles personajes.
 */
export function filasCsv(filas, modelo, conPersonajes = false) {
  const salida = []
  for (const f of filas) {
    const ejemplo = f.r.ejemplo
    const intentos = Math.max(f.clasificacion.length, f.estilos.length)
    for (let i = 0; i < intentos; i++) {
      const c = f.clasificacion[i]
      const e = f.estilos[i]
      const tipo = c?.ok ? anotacionDe(c).tipo : ''
      const hayEstilo = e?.ok ? e.estilos.length > 0 : null
      salida.push({
        prompt: f.prompt,
        intento: i + 1,
        tipo,
        etiquetas: c?.ok ? c.labels.join(', ') : '',
        motivo: c?.ok ? (anotacionDe(c).motivo ?? '') : '',
        personajes: c?.ok ? (c.characters ?? []).join(', ') : '',
        estilos: e?.ok ? e.estilos.join(', ') : '',
        hay_estilo: siNo(hayEstilo),
        segundos_clasificador: c ? (c.ms / 1000).toFixed(2) : '',
        segundos_estilos: e ? (e.ms / 1000).toFixed(2) : '',
        error_clasificador: c && !c.ok ? c.error || 'sin respuesta' : '',
        error_estilos: e && !e.ok ? e.error || 'sin respuesta' : '',
        grupo_del_ejemplo: ejemplo?.grupo ?? '',
        tipo_esperado: ejemplo?.tipo ?? '',
        estilo_esperado: siNo(ejemplo?.estilo),
        acierta_tipo: ejemplo && ejemplo.tipo !== null && c?.ok ? siNo(tipo === ejemplo.tipo) : '',
        acierta_estilo: ejemplo && ejemplo.estilo !== null && hayEstilo !== null ? siNo(hayEstilo === ejemplo.estilo) : '',
        clasificador: conPersonajes ? 'etiquetas y personajes' : 'solo etiquetas',
        modelo: modelo ?? ''
      })
    }
  }
  return salida
}
