<script>
  // El campo del prompt. Se escribe en un <textarea> de verdad (teclado, selección, pegar, cursor),
  // pero sus letras son transparentes: lo que se ve es una capa encima, con la misma letra y el
  // mismo acomodo, donde cada carácter nuevo nace con un destello y se asienta.
  import { autoAltura } from '$lib/autoAltura'

  let {
    value = $bindable(''),
    elemento = $bindable(null),
    placeholder = '',
    onkeydown = undefined
  } = $props()

  // De aquí para arriba la capa pinta el texto corrido, sin animar: miles de piezas pesarían.
  const TOPE = 3000
  // Al pegar o al llegar texto de golpe, las letras entran en cascada, hasta este retraso.
  const PASO_MS = 14
  const RETRASO_MAX_MS = 320

  // Letras que se dibujan sueltas sin cambiar de forma. Las demás escrituras (árabe, hebreo,
  // devanagari...) enlazan sus letras entre sí: esas van por trozos enteros, sin partirlas.
  const SUELTA =
    /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}]+$/u
  const BLANCO = /^\s+$/

  const segmentador =
    typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

  function partir(texto) {
    const grafemas = segmentador ? Array.from(segmentador.segment(texto), (s) => s.segment) : Array.from(texto)
    const piezas = []
    let trozo = ''
    for (const g of grafemas) {
      if (SUELTA.test(g)) {
        if (trozo) {
          piezas.push({ c: trozo, junto: true })
          trozo = ''
        }
        piezas.push({ c: g, junto: false })
      } else trozo += g
    }
    if (trozo) piezas.push({ c: trozo, junto: true })
    return piezas
  }

  let piezas = $state.raw([])
  let corrido = $state(false)
  let capa = $state(null)

  let previas = []
  let siguienteId = 1
  let primera = true

  $effect(() => {
    const texto = value ?? ''
    if (texto.length > TOPE) {
      corrido = true
      previas = []
      piezas = []
      primera = false
      return
    }

    const nuevas = partir(texto)
    // Lo que ya estaba (al cargar, o al volver del texto corrido) no se anima.
    const animar = !primera && !corrido
    corrido = false
    primera = false

    // Se conserva lo que no cambió al principio y al final; lo de en medio es lo recién escrito.
    let ini = 0
    const tope = Math.min(previas.length, nuevas.length)
    while (ini < tope && previas[ini].c === nuevas[ini].c) ini++
    let fin = 0
    while (fin < tope - ini && previas[previas.length - 1 - fin].c === nuevas[nuevas.length - 1 - fin].c) fin++

    const resultado = new Array(nuevas.length)
    for (let i = 0; i < ini; i++) resultado[i] = previas[i]
    for (let i = 0; i < fin; i++) resultado[nuevas.length - 1 - i] = previas[previas.length - 1 - i]
    let orden = 0
    for (let i = ini; i < nuevas.length - fin; i++) {
      const blanco = BLANCO.test(nuevas[i].c)
      resultado[i] = {
        id: siguienteId++,
        c: nuevas[i].c,
        junto: nuevas[i].junto,
        nuevo: animar && !blanco,
        retraso: Math.min(orden * PASO_MS, RETRASO_MAX_MS)
      }
      if (!blanco) orden++
    }
    previas = resultado
    piezas = resultado
  })

  // La capa sigue al campo: mismo desplazamiento y, si sale la barra de scroll, le deja su hueco.
  function seguir() {
    if (!capa || !elemento) return
    const barra = elemento.offsetWidth - elemento.clientWidth - elemento.clientLeft * 2
    capa.style.setProperty('--barra', `${Math.max(0, barra)}px`)
    capa.scrollTop = elemento.scrollTop
    capa.scrollLeft = elemento.scrollLeft
  }

  $effect(() => {
    value
    seguir()
    // El alto del campo cambia con una transición corta: se vuelve a cuadrar al terminar.
    const cuadro = requestAnimationFrame(seguir)
    const luego = setTimeout(seguir, 220)
    return () => {
      cancelAnimationFrame(cuadro)
      clearTimeout(luego)
    }
  })

  // Un salto de línea al final no ocupa renglón en la capa si no se le pone otro detrás.
  const cola = $derived((value ?? '').endsWith('\n') ? '\n' : '')
</script>

<div class="campo-prompt">
  <textarea
    maxlength="50000"
    bind:this={elemento}
    bind:value
    use:autoAltura={value}
    {placeholder}
    {onkeydown}
    onscroll={seguir}
  ></textarea>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="capa" aria-hidden="true" bind:this={capa}>{#if corrido}{value}{:else}{#each piezas as p (p.id)}<span
          class:nuevo={p.nuevo}
          class:junto={p.junto}
          style:animation-delay={p.nuevo && p.retraso ? `${p.retraso}ms` : null}>{p.c}</span
        >{/each}{/if}{cola}</div>
</div>

<style>
  .campo-prompt {
    position: relative;
    width: 100%;
    max-width: 600px;
  }

  textarea,
  .capa {
    box-sizing: border-box;
    padding: 1rem;
    border: 2px solid transparent;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto;
    font-size: 1rem;
    line-height: 1.4;
    letter-spacing: normal;
    /* Sin ajustes entre pares de letras: así el campo y la capa miden igual en todo navegador. */
    font-kerning: none;
    font-variant-ligatures: none;
    text-align: center;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    word-break: normal;
  }

  textarea {
    display: block;
    width: 100%;
    margin: 0;
    /* El alto lo pone autoAltura: lo justo para el texto (o el placeholder), hasta este tope. */
    max-height: 45vh;
    border-color: rgba(255, 255, 255, 0.3);
    border-radius: 8px;
    resize: none;
    overflow-y: auto;
    background-color: var(--vidrio);
    /* Las letras las pinta la capa. */
    color: transparent;
    caret-color: white;
    transition: height 0.15s ease;
  }

  textarea::placeholder {
    color: rgba(255, 255, 255, 0.95);
    opacity: 1;
  }

  textarea::selection {
    color: transparent;
    background: rgba(140, 200, 255, 0.4);
  }

  textarea:focus {
    outline: none;
    border-color: rgba(255, 255, 255, 0.8);
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.1);
  }

  .capa {
    position: absolute;
    inset: 0;
    padding-right: calc(1rem + var(--barra, 0px));
    overflow: hidden;
    pointer-events: none;
    color: white;
    border-radius: 8px;
  }

  /* En árabe la página da a cada elemento su propio sentido de lectura; las piezas de la capa son
     parte de un mismo texto y no deben aislarse. */
  .capa span {
    unicode-bidi: normal !important;
  }

  .capa span.nuevo {
    position: relative;
    animation: nace 1.1s ease-out backwards;
  }

  /* Los trozos de letras enlazadas se repintan enteros con cada letra: un destello más suave. */
  .capa span.nuevo.junto {
    animation: destello 0.7s ease-out backwards;
  }

  @keyframes nace {
    0% {
      opacity: 0;
      top: 0.55em;
      filter: blur(6px);
      color: #6fd6ff;
      text-shadow:
        0 0 8px #6fd6ff,
        0 0 18px #4fb4ff,
        0 0 34px #6a6cff;
    }
    25% {
      opacity: 1;
      top: 0;
      filter: blur(0);
      color: #8fe2ff;
      text-shadow:
        0 0 6px #8fe2ff,
        0 0 14px #4fb4ff,
        0 0 26px #5f7dff,
        0 0 44px #6a5cff;
    }
    55% {
      color: #b9eeff;
      text-shadow:
        0 0 6px #8fe2ff,
        0 0 14px #4fb4ff,
        0 0 26px #5f7dff,
        0 0 44px rgba(106, 92, 255, 0.6);
    }
    100% {
      opacity: 1;
      top: 0;
      filter: blur(0);
      color: white;
      text-shadow:
        0 0 6px rgba(143, 226, 255, 0),
        0 0 14px rgba(79, 180, 255, 0),
        0 0 26px rgba(95, 125, 255, 0),
        0 0 44px rgba(106, 92, 255, 0);
    }
  }

  @keyframes destello {
    0% {
      opacity: 0.55;
      color: #8fe2ff;
      text-shadow:
        0 0 6px #8fe2ff,
        0 0 16px #4fb4ff,
        0 0 30px #5f7dff;
    }
    100% {
      opacity: 1;
      color: white;
      text-shadow:
        0 0 6px rgba(143, 226, 255, 0),
        0 0 16px rgba(79, 180, 255, 0),
        0 0 30px rgba(95, 125, 255, 0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    textarea {
      transition: none;
    }
    .capa span.nuevo,
    .capa span.nuevo.junto {
      animation: none;
    }
  }
</style>
