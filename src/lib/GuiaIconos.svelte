<script>
  // Guía de los íconos de la imagen: la primera vez que alguien los ve, los explica en dos pasos (verla en
  // grande y descargarla). Señala el ícono de verdad, oscurece lo demás y pide un «OK, entendido» en cada paso.
  // Es un <dialog>: mientras está abierto no se puede tocar lo de atrás, y al cerrarse el foco regresa a su lugar.
  import { onMount, tick } from 'svelte'
  import { t } from 'svelte-i18n'

  // iconos: el elemento con los dos botones, en el orden de PASOS. alTerminar: se llama tras el último «OK».
  let { iconos, alTerminar } = $props()

  const PASOS = [
    { dibujo: '⤢', titulo: 'buttons.viewFullSize', texto: 'guia.grande' },
    { dibujo: '⬇️', titulo: 'buttons.download', texto: 'guia.descargar' }
  ]
  const ESPERA_MS = 1600 // para que primero se vea la imagen (su entrada dura 0.75 s)
  const ORILLA = 12 // lo menos que se separa el globo de las orillas de la ventana, en px
  const SEPARACION = 28 // del ícono al globo: ahí caben el aro y el pico

  let paso = $state(0)
  let dialogo = $state()
  let globo = $state()
  // En px de la ventana: el centro del ícono (ahí va el aro) y la esquina del globo. `lado`: de qué lado del
  // ícono queda el globo.
  let lugar = $state.raw({ x: 0, y: 0, izquierda: 0, arriba: 0, lado: 'arriba' })

  function acomodar() {
    const r = iconos.children[paso].getBoundingClientRect()
    const { offsetWidth: ancho, offsetHeight: alto } = globo
    const { clientWidth: anchoVentana, clientHeight: altoVentana } = dialogo
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const sobre = r.top - SEPARACION - alto
    const debajo = r.bottom + SEPARACION
    // De preferencia arriba, para no tapar la imagen. En un teléfono acostado no cabe ni arriba ni abajo.
    const lado = sobre >= ORILLA ? 'arriba' : debajo + alto <= altoVentana - ORILLA ? 'debajo' : 'costado'
    const dentro = (valor, tope) => Math.max(ORILLA, Math.min(valor, tope - ORILLA))
    const nuevo = {
      x,
      y,
      izquierda: dentro(lado === 'costado' ? r.left - SEPARACION - ancho : x - ancho / 2, anchoVentana - ancho),
      arriba: dentro({ arriba: sobre, debajo, costado: y - alto / 2 }[lado], altoVentana - alto),
      lado
    }
    if (Object.keys(nuevo).some((k) => nuevo[k] !== lugar[k])) lugar = nuevo
  }

  // Si los íconos no se ven (la imagen quedó más abajo, o se giró el teléfono), se traen al centro.
  function traer() {
    if (!dialogo.open) return
    const r = iconos.getBoundingClientRect()
    if (r.top >= 60 && r.bottom <= dialogo.clientHeight - 60) return
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches
    iconos.scrollIntoView({ block: 'center', behavior: quieto ? 'auto' : 'smooth' })
  }

  async function entendido() {
    if (paso === PASOS.length - 1) {
      dialogo.close()
      return
    }
    paso++
    await tick()
    acomodar() // sin esperar al siguiente cuadro: si no, el texto nuevo se alcanza a ver en el lugar de antes
  }

  onMount(() => {
    let vigente = true
    let cuadro = 0
    const desplazable = document.body.style.overflow
    // El ícono se puede mover (al traerlo al centro, o si la ventana cambia de tamaño): se le sigue mientras dure.
    const seguir = () => {
      acomodar()
      cuadro = requestAnimationFrame(seguir)
    }
    const abrir = async () => {
      await iconos.parentElement.querySelector('img')?.decode().catch(() => {}) // que ya se vea la imagen
      await new Promise((listo) => setTimeout(listo, ESPERA_MS))
      if (!vigente) return
      dialogo.showModal()
      // El foco va al globo y no al botón: quien esté escribiendo no da el «OK» sin querer.
      globo.focus({ preventScroll: true })
      document.body.style.overflow = 'hidden'
      traer()
      seguir()
    }
    abrir()
    return () => {
      vigente = false
      cancelAnimationFrame(cuadro)
      document.body.style.overflow = desplazable
    }
  })
</script>

<svelte:window onresize={traer} />

<!-- Esc vale como el «OK» del paso en que va. -->
<dialog
  bind:this={dialogo}
  aria-labelledby="guia-titulo"
  aria-describedby="guia-texto"
  oncancel={(evento) => {
    evento.preventDefault()
    entendido()
  }}
  onclose={alTerminar}
>
  {#key paso}
    <div class="aro" style:left="{lugar.x}px" style:top="{lugar.y}px"></div>
  {/key}
  <div
    class="globo {lugar.lado}"
    bind:this={globo}
    tabindex="-1"
    style:left="{lugar.izquierda}px"
    style:top="{lugar.arriba}px"
    style:--pico="{lugar.x - lugar.izquierda}px"
  >
    <div aria-live="polite">
      <p class="cuenta">{$t('guia.paso', { values: { n: paso + 1, total: PASOS.length } })}</p>
      <h2 id="guia-titulo"><span class="dibujo" aria-hidden="true">{PASOS[paso].dibujo}</span>{$t(PASOS[paso].titulo)}</h2>
      <p id="guia-texto">{$t(PASOS[paso].texto)}</p>
    </div>
    <!-- El segundo clic de un doble clic no cuenta: se saltaría el paso siguiente sin leerlo. -->
    <button type="button" onclick={(evento) => evento.detail < 2 && entendido()}>{$t('guia.ok')}</button>
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    overflow: hidden;
  }

  dialog::backdrop {
    background: none;
  }

  /* El hueco por el que se ve el ícono; la sombra enorme es lo que oscurece el resto de la página. */
  .aro {
    position: absolute;
    width: 58px;
    height: 58px;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    box-shadow: 0 0 0 3px #fff, 0 0 26px 8px rgba(110, 180, 255, 0.9), 0 0 0 200vmax rgba(0, 6, 24, 0.66);
  }

  .aro::after {
    content: '';
    position: absolute;
    inset: -3px;
    border: 3px solid #a9d2ff;
    border-radius: 50%;
    animation: late 1.5s ease-out infinite;
  }

  @keyframes late {
    from { transform: scale(1); opacity: 0.9; }
    to { transform: scale(1.65); opacity: 0; }
  }

  /* La misma caja blanca de las demás ventanas del sitio. */
  .globo {
    position: absolute;
    box-sizing: border-box;
    width: min(330px, 100% - 24px);
    padding: 1.1rem 1.3rem 1.25rem;
    background: #fff;
    border-radius: 16px;
    box-shadow: 0 0 60px rgba(0, 82, 204, 0.5), 0 8px 32px rgba(0, 0, 0, 0.3);
    color: #444;
    outline: none;
  }

  .globo::after {
    content: '';
    position: absolute;
    left: var(--pico);
    width: 18px;
    height: 18px;
    background: #fff;
    transform: translateX(-50%) rotate(45deg);
  }

  .globo.arriba::after {
    bottom: -8px;
  }

  .globo.debajo::after {
    top: -8px;
  }

  .globo.costado::after {
    display: none;
  }

  .cuenta {
    margin: 0 0 0.5rem;
    color: #5b6b82;
    font-size: 0.85rem;
    font-weight: 600;
  }

  h2 {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0 0 0.6rem;
    color: #0052cc;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.25;
  }

  /* Igual que el botón de verdad (.action-btn en +page.svelte). */
  .dibujo {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: #2b3240;
    color: #fff;
    font-size: 1.1rem;
    font-weight: 400;
  }

  #guia-texto {
    margin: 0 0 1.1rem;
    font-size: 1rem;
    line-height: 1.5;
  }

  button {
    width: 100%;
    padding: 0.75rem 1rem;
    border: none;
    border-radius: 8px;
    background: linear-gradient(135deg, #0052cc 0%, #004999 100%);
    box-shadow: 0 4px 15px rgba(0, 82, 204, 0.3);
    color: #fff;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    transition: box-shadow 0.2s ease;
  }

  button:hover {
    box-shadow: 0 6px 25px rgba(0, 82, 204, 0.5);
  }

  button:focus-visible {
    outline: 3px solid #4a90e2;
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .aro::after {
      animation: none;
      opacity: 0;
    }
  }
</style>
