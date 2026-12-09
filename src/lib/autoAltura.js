// Acción para <textarea>: lo deja del alto justo para lo que tiene escrito (o para su placeholder,
// si está vacío) y lo va ajustando al escribir, sin pasar de su max-height de CSS; de ahí para
// arriba sale la barra de scroll. Uso: <textarea use:autoAltura={texto} ...>, donde `texto` es lo
// que tiene el campo: así también se ajusta cuando el código cambia el texto, no solo al teclear.
//
// Mide con una copia invisible del textarea (mismo ancho, misma letra, mismos rellenos) colgada
// del body: el textarea real nunca se encoge para medir, así que la página no brinca.

// Lo que cambia cuánto ocupa el texto; se copia tal cual del textarea a la copia.
const ESTILOS = [
  'box-sizing',
  'width',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'font-stretch',
  'font-kerning',
  'font-variant-ligatures',
  'letter-spacing',
  'word-spacing',
  'line-height',
  'text-transform',
  'text-indent',
  'tab-size',
  'white-space',
  'word-break',
  'overflow-wrap',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style'
]

export function autoAltura(nodo, _texto) {
  const copia = document.createElement('textarea')
  copia.setAttribute('aria-hidden', 'true')
  copia.tabIndex = -1
  copia.rows = 1
  Object.assign(copia.style, {
    position: 'absolute',
    top: '0',
    left: '-10000px',
    visibility: 'hidden',
    pointerEvents: 'none',
    height: '0',
    minHeight: '0',
    maxHeight: 'none',
    overflow: 'hidden',
    resize: 'none'
  })
  document.body.appendChild(copia)

  let anchoAnterior = -1
  let vivo = true

  function ajustar() {
    // Oculto (otra pestaña, display: none) no tiene ancho: se ajusta cuando vuelva a verse.
    if (!vivo || nodo.offsetWidth === 0) return
    const estilo = getComputedStyle(nodo)
    for (const nombre of ESTILOS) copia.style.setProperty(nombre, estilo.getPropertyValue(nombre))
    copia.value = nodo.value || nodo.placeholder || ' '

    // scrollHeight trae el texto más los rellenos, sin los bordes; se pasa a lo que mide
    // `height` según el box-sizing del textarea.
    const px = (nombre) => parseFloat(estilo.getPropertyValue(nombre)) || 0
    let alto = copia.scrollHeight
    if (estilo.boxSizing === 'border-box') alto += px('border-top-width') + px('border-bottom-width')
    else alto -= px('padding-top') + px('padding-bottom')

    alto = Math.max(alto, px('min-height'))
    const maximo = parseFloat(estilo.maxHeight) // NaN si no tiene tope
    const topado = Number.isFinite(maximo) && alto > maximo
    nodo.style.height = `${Math.ceil(topado ? maximo : alto)}px`
    // Mientras quepa, sin barra (si no, a veces sale una por medio pixel de redondeo).
    nodo.style.overflowY = topado ? 'auto' : 'hidden'
  }

  // Si cambia el ancho (girar el teléfono, cambiar el tamaño de la ventana) el texto se acomoda
  // en otras líneas. Los cambios de alto los causa esta misma acción: esos no cuentan.
  const alCambiarTamano = new ResizeObserver((entradas) => {
    const ancho = entradas[0].contentRect.width
    if (ancho === anchoAnterior) return
    anchoAnterior = ancho
    ajustar()
  })
  alCambiarTamano.observe(nodo)

  // El placeholder cambia con el idioma (ES/EN).
  const alCambiarPlaceholder = new MutationObserver(ajustar)
  alCambiarPlaceholder.observe(nodo, { attributes: true, attributeFilter: ['placeholder'] })

  nodo.addEventListener('input', ajustar)
  // La letra puede terminar de cargar después y ocupar otro ancho.
  document.fonts?.ready.then(ajustar)
  ajustar()

  return {
    update() {
      ajustar()
    },
    destroy() {
      vivo = false
      alCambiarTamano.disconnect()
      alCambiarPlaceholder.disconnect()
      nodo.removeEventListener('input', ajustar)
      copia.remove()
    }
  }
}
