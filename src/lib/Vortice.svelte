<script>
  // Vórtice de partículas: una pequeña vía láctea que gira donde estaba el botón de crear,
  // mientras se genera la imagen. Las partículas nacen en las orillas de la página y caen en
  // espiral hacia el centro del vórtice; conforme avanza la generación hay cada vez más.
  //
  // Se dibuja en un lienzo que cubre toda la ventana (sin estorbar los clics) para que las
  // partículas puedan cruzar la página; el centro del vórtice es el elemento `ancla`.
  import { onMount } from 'svelte'

  // ancla: elemento sobre el que gira la galaxia. progreso: 0..100 (si no avanza, crece con el tiempo);
  // cuando lo hay, se escribe como porcentaje en el centro de la galaxia.
  // adelanto: segundos que se simulan de golpe al montar (solo para capturas de prueba).
  let { ancla, progreso = 0, adelanto = 0 } = $props()

  let lienzo = $state()

  const MIN_PARTICULAS = 90
  const MAX_PARTICULAS = 640
  // Inclinación del disco: se ve como una galaxia de lado, no como un círculo.
  const ACHATADO = 0.42
  const LADEO = -0.38
  const COLORES = ['255,255,255', '190,225,255', '130,195,255', '200,180,255', '255,236,200']

  onMount(() => {
    const ctx = lienzo.getContext('2d')
    const particulas = []
    let cuadro = 0
    let anterior = 0
    let transcurrido = 0
    let ancho = 0
    let alto = 0
    let dpr = 1
    const cosL = Math.cos(LADEO)
    const sinL = Math.sin(LADEO)
    const letra = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

    function ajustar() {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      ancho = window.innerWidth
      alto = window.innerHeight
      lienzo.width = Math.round(ancho * dpr)
      lienzo.height = Math.round(alto * dpr)
    }

    // Una partícula nueva: lejos (más allá de la orilla de la ventana), con la órbita en la que
    // va a terminar. La mayoría termina cerca del núcleo; algunas en los brazos de afuera.
    function nacer(cx, cy) {
      const lejos = Math.hypot(Math.max(cx, ancho - cx), Math.max(cy, alto - cy)) * (1.0 + Math.random() * 0.25)
      const u = Math.random()
      particulas.push({
        ang: Math.random() * Math.PI * 2,
        r: lejos,
        orbita: 10 + 150 * u * u,
        caida: 0.55 + Math.random() * 0.6,
        tam: 1.0 + Math.random() * Math.random() * 2.6,
        color: COLORES[Math.floor(Math.random() * COLORES.length)],
        brillo: 0.6 + Math.random() * 0.4,
        fase: Math.random() * Math.PI * 2,
        x: null,
        y: null
      })
    }

    function animar(ahora) {
      cuadro = requestAnimationFrame(animar)
      const dt = anterior ? Math.min(0.05, (ahora - anterior) / 1000) : 0
      anterior = ahora
      paso(dt)
    }

    function paso(dt) {
      transcurrido += dt

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, ancho, alto)
      if (!ancla) return
      const caja = ancla.getBoundingClientRect()
      const cx = caja.left + caja.width / 2
      const cy = caja.top + caja.height / 2

      // Cuántas debe haber: lo que diga el progreso, o lo que lleve de tiempo si no hay progreso.
      const avance = Math.max(Math.min(1, progreso / 100), 1 - Math.exp(-transcurrido / 9))
      const meta = MIN_PARTICULAS + (MAX_PARTICULAS - MIN_PARTICULAS) * avance
      let porNacer = Math.min(6, meta - particulas.length)
      while (porNacer-- > 0) nacer(cx, cy)

      // Un hueco oscuro detrás, para que las partículas resalten sobre el cristal.
      const sombra = ctx.createRadialGradient(cx, cy, 0, cx, cy, 210)
      sombra.addColorStop(0, 'rgba(0,6,28,0.8)')
      sombra.addColorStop(0.55, 'rgba(0,6,28,0.55)')
      sombra.addColorStop(1, 'rgba(0,6,28,0)')
      ctx.fillStyle = sombra
      ctx.beginPath()
      ctx.arc(cx, cy, 210, 0, Math.PI * 2)
      ctx.fill()

      ctx.globalCompositeOperation = 'lighter'

      // Núcleo: un resplandor que crece con el avance.
      const radioNucleo = 34 + 28 * avance
      const nucleo = ctx.createRadialGradient(cx, cy, 0, cx, cy, radioNucleo)
      nucleo.addColorStop(0, `rgba(255,250,235,${0.55 + 0.35 * avance})`)
      nucleo.addColorStop(0.25, `rgba(170,210,255,${0.28 + 0.2 * avance})`)
      nucleo.addColorStop(1, 'rgba(90,150,255,0)')
      ctx.fillStyle = nucleo
      ctx.beginPath()
      ctx.arc(cx, cy, radioNucleo, 0, Math.PI * 2)
      ctx.fill()

      ctx.lineCap = 'round'
      for (const p of particulas) {
        // Cae hacia su órbita (rápido de lejos, suave al llegar) y gira más aprisa entre más cerca.
        p.r += (p.orbita - p.r) * (1 - Math.exp(-dt * p.caida))
        p.ang += dt * (0.45 + 34 / (p.r + 18))

        // Qué tan "en el disco" está: de lejos viaja en plano, al llegar se acomoda en el disco ladeado.
        const cerca = Math.min(1, Math.max(0, 1 - (p.r - p.orbita) / 160))
        const achate = 1 - (1 - ACHATADO) * cerca * cerca
        const ox = Math.cos(p.ang) * p.r
        const oy = Math.sin(p.ang) * p.r * achate
        const giro = cerca * cerca
        const x = cx + ox * (1 - giro + giro * cosL) - oy * giro * sinL
        const y = cy + ox * giro * sinL + oy * (1 - giro + giro * cosL)

        const titila = 0.75 + 0.25 * Math.sin(transcurrido * 3 + p.fase)
        const alfa = p.brillo * titila * (0.6 + 0.4 * cerca)
        if (p.x !== null && cerca < 0.98) {
          // En camino: deja una estela corta.
          ctx.strokeStyle = `rgba(${p.color},${alfa * 0.8})`
          ctx.lineWidth = p.tam
          ctx.beginPath()
          // (alargada tres veces lo que avanzó en este cuadro, para que se note que viene volando)
          ctx.moveTo(x - (x - p.x) * 3, y - (y - p.y) * 3)
          ctx.lineTo(x, y)
          ctx.stroke()
        } else {
          ctx.fillStyle = `rgba(${p.color},${alfa})`
          ctx.beginPath()
          ctx.arc(x, y, p.tam * 0.75, 0, Math.PI * 2)
          ctx.fill()
        }
        p.x = x
        p.y = y
      }
      ctx.globalCompositeOperation = 'source-over'

      // El porcentaje, al centro: blanco con contorno oscuro para que se lea sobre el resplandor.
      if (progreso > 0) {
        const texto = `${Math.min(100, Math.floor(progreso))}%`
        ctx.font = `700 26px ${letra}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.lineJoin = 'round'
        ctx.lineWidth = 5
        ctx.strokeStyle = 'rgba(0,10,44,0.85)'
        ctx.strokeText(texto, cx, cy + 1)
        ctx.fillStyle = '#fff'
        ctx.fillText(texto, cx, cy + 1)
      }
    }

    function alCambiarVisibilidad() {
      anterior = 0
    }

    ajustar()
    for (let t = 0; t < adelanto; t += 1 / 60) paso(1 / 60)
    window.addEventListener('resize', ajustar)
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    cuadro = requestAnimationFrame(animar)

    return () => {
      cancelAnimationFrame(cuadro)
      window.removeEventListener('resize', ajustar)
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
    }
  })
</script>

<canvas bind:this={lienzo} aria-hidden="true"></canvas>

<style>
  canvas {
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    pointer-events: none;
    z-index: 50;
    display: block;
  }
</style>
