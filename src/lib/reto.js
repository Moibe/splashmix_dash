// La verificación anti-robots (Turnstile de Cloudflare) de las imágenes gratis sin cuenta, del lado del
// navegador: carga el widget y le pide un token, que después revisa el servidor (/api/gratis/reto).
// Casi siempre se resuelve sola y sin que se vea nada; solo si Cloudflare duda aparece una casilla en
// el contenedor.
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const CARGA_MS = 15000
// Lo que se espera mientras no se ve nada: la página no avisa que está verificando, así que no puede
// quedarse así mucho rato.
const SILENCIO_MS = 30000
// Con la casilla a la vista, la persona necesita su tiempo.
const CASILLA_MS = 120000

let carga = null

/** Carga el script de Turnstile una sola vez. Lanza si no se puede (sin red, un bloqueador). */
export function cargarReto() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!carga) {
    carga = new Promise((listo, falla) => {
      const s = document.createElement('script')
      const reloj = setTimeout(() => falla(new Error('Turnstile no cargó a tiempo')), CARGA_MS)
      s.src = SCRIPT
      s.async = true
      s.onload = () => {
        clearTimeout(reloj)
        window.turnstile ? listo(window.turnstile) : falla(new Error('Turnstile cargó sin widget'))
      }
      s.onerror = () => {
        clearTimeout(reloj)
        s.remove()
        falla(new Error('No se pudo cargar Turnstile'))
      }
      document.head.appendChild(s)
    }).catch((err) => {
      carga = null // la siguiente vez se intenta de nuevo
      throw err
    })
  }
  return carga
}

/**
 * Pide un token dibujando el widget en `contenedor`. Devuelve el token, o null si no se pudo
 * (no cargó, Cloudflare no dejó pasar, se agotó el tiempo). `alPedirCasilla` avisa cuando Cloudflare
 * necesita que la persona marque su casilla: hasta entonces el widget no enseña nada.
 */
export async function pedirToken(siteKey, contenedor, { idioma = 'auto', alPedirCasilla } = {}) {
  let turnstile
  try {
    turnstile = await cargarReto()
  } catch (err) {
    console.warn('⚠️ Verificación anti-robots:', err?.message || err)
    return null
  }
  return new Promise((entregar) => {
    let id
    let reloj
    const fin = (token) => {
      clearTimeout(reloj)
      try {
        if (id !== undefined) turnstile.remove(id)
      } catch {}
      entregar(token)
    }
    reloj = setTimeout(() => fin(null), SILENCIO_MS)
    try {
      id = turnstile.render(contenedor, {
        sitekey: siteKey,
        language: idioma,
        theme: 'dark',
        appearance: 'interaction-only',
        callback: (token) => fin(token),
        'before-interactive-callback': () => {
          clearTimeout(reloj)
          reloj = setTimeout(() => fin(null), CASILLA_MS)
          alPedirCasilla?.()
        },
        'error-callback': (codigo) => {
          console.warn('⚠️ Verificación anti-robots: Turnstile dio el error', codigo)
          fin(null)
          return true // ya se atendió: que no lo repita en la consola
        },
        'unsupported-callback': () => fin(null),
        'timeout-callback': () => fin(null)
      })
    } catch (err) {
      console.warn('⚠️ Verificación anti-robots:', err?.message || err)
      fin(null)
    }
  })
}
