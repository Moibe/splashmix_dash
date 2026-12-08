import { addMessages, init, locale } from 'svelte-i18n'
import es from '../locales/es.json'
import en from '../locales/en.json'
import de from '../locales/de.json'
import fr from '../locales/fr.json'
import pt from '../locales/pt.json'
import ar from '../locales/ar.json'

// Los idiomas de la página, en el orden del menú. `nombre` va en su propio idioma; `rtl` es para los
// que se escriben de derecha a izquierda.
export const IDIOMAS = [
  { codigo: 'es', nombre: 'Español', mensajes: es },
  { codigo: 'en', nombre: 'English', mensajes: en },
  { codigo: 'de', nombre: 'Deutsch', mensajes: de },
  { codigo: 'fr', nombre: 'Français', mensajes: fr },
  { codigo: 'pt', nombre: 'Português', mensajes: pt },
  { codigo: 'ar', nombre: 'العربية', mensajes: ar, rtl: true }
]

export const idiomaDe = (codigo) => IDIOMAS.find((i) => i.codigo === codigo) ?? null

for (const { codigo, mensajes } of IDIOMAS) addMessages(codigo, mensajes)

/**
 * Cambia el idioma de la página y lo recuerda para la siguiente visita. Con `aMano` (lo eligió la
 * persona en el menú) queda anotado, para que el idioma por país de su cuenta ya no se lo cambie.
 */
export function elegirIdioma(codigo, { aMano = false } = {}) {
  if (!idiomaDe(codigo)) return
  locale.set(codigo)
  localStorage.setItem('locale', codigo)
  if (aMano) localStorage.setItem('idiomaElegido', '1')
}

export const idiomaElegidoAMano = () => localStorage.getItem('idiomaElegido') === '1'

// El idioma guardado, o español.
function getInitialLocale() {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('locale')
    if (idiomaDe(saved)) return saved
  }
  return 'es'
}

init({
  fallbackLocale: 'es',
  initialLocale: getInitialLocale()
})

// El documento dice en qué idioma está (lectores de pantalla, traductores del navegador) y los textos
// en árabe se acomodan de derecha a izquierda. La distribución de la página no se voltea.
if (typeof document !== 'undefined') {
  locale.subscribe((codigo) => {
    const idioma = idiomaDe(codigo)
    if (!idioma) return
    document.documentElement.lang = idioma.codigo
    document.documentElement.classList.toggle('idioma-rtl', !!idioma.rtl)
  })
}
