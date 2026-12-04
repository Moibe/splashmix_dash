<script>
  // Fondo animado: un caleidoscopio de cristal que se deshace en pedazos. Los fragmentos nacen
  // en el centro, viajan hacia afuera y se van separando. Todo lo dibuja un shader (WebGL), así
  // que el trabajo lo hace la tarjeta gráfica y la página no se traba.
  //
  // Va detrás del contenido: el contenedor debe tener `isolation: isolate` y su propio fondo,
  // que es lo que se ve si el navegador no tiene WebGL.
  import { onMount } from 'svelte'

  // tiempoFijo (segundos): dibuja un solo cuadro en ese instante, sin animar.
  // cargando: mientras es true (se está generando una imagen) los cristales brincan y forman un
  //   remolino hacia el centro, cada vez más tupido.
  // activo: avisa hacia afuera si el fondo se está animando; si no (sin WebGL o con "reducir
  //   movimiento"), la página enseña su barra de progreso de siempre.
  let { tiempoFijo = null, cargando = false, activo = $bindable(false) } = $props()

  // Cuándo llegó la última imagen: dispara el destello ("zaz").
  let zazEn = -Infinity

  /** Destello: una onda de luz que sale del centro. La página lo llama cuando llega la imagen. */
  export function zaz() {
    zazEn = performance.now()
  }

  let lienzo = $state()
  let listo = $state(false)

  const VERTICE = `
    attribute vec2 aPos;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `

  const FRAGMENTO = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    uniform vec2 uRes;
    uniform float uT;
    uniform float uRot;     // giro acumulado de todo el caleidoscopio
    uniform float uFlujo;   // avance acumulado de los fragmentos (hacia afuera; al cargar, hacia adentro)
    uniform float uCarga;   // 0..1: qué tanto está en modo "generando"
    uniform float uDenso;   // 0..1: crece mientras dura la carga
    uniform float uTorsion; // cuánto se tuerce el dibujo en espiral (radianes, en el centro)
    uniform float uZaz;     // 0..1: avance del destello; 1 o más = no hay

    const float PI = 3.14159265;
    const float LADOS = 6.0;   // 6 sectores con espejo: 12 gajos iguales
    const float K = 4.6;       // cuántos fragmentos caben por gajo
    const float FINO = 2.7;    // cuántos pedacitos salen de cada fragmento, por lado

    // Números al azar a partir de una celda (sin senos: da lo mismo en cualquier tarjeta).
    vec2 azar(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.xx + p3.yz) * p3.zy);
    }

    // Mosaico de Voronoi: devuelve la distancia al borde del fragmento; en id, cuál fragmento es,
    // y en centro, hacia dónde queda su centro.
    float mosaico(vec2 x, out vec2 id, out vec2 centro) {
      vec2 n = floor(x);
      vec2 f = fract(x);
      vec2 mg = vec2(0.0);
      vec2 mr = vec2(0.0);
      float md = 8.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 g = vec2(float(i), float(j));
          vec2 r = g + azar(n + g) - f;
          float d = dot(r, r);
          if (d < md) {
            md = d;
            mr = r;
            mg = g;
          }
        }
      }
      md = 8.0;
      for (int j = -2; j <= 2; j++) {
        for (int i = -2; i <= 2; i++) {
          vec2 g = mg + vec2(float(i), float(j));
          vec2 r = g + azar(n + g) - f;
          vec2 dif = r - mr;
          if (dot(dif, dif) > 0.00001) {
            md = min(md, dot(0.5 * (mr + r), normalize(dif)));
          }
        }
      }
      id = n + mg;
      centro = mr;
      return md;
    }

    // Los azules del sitio, con algún fragmento cian y alguno violeta, como un prisma.
    vec3 paleta(float h) {
      vec3 hondo = vec3(0.02, 0.15, 0.46);
      vec3 rey = vec3(0.04, 0.34, 0.84);
      vec3 cian = vec3(0.14, 0.60, 0.98);
      vec3 violeta = vec3(0.42, 0.34, 0.93);
      vec3 c = mix(hondo, rey, smoothstep(0.0, 0.62, h));
      c = mix(c, cian, smoothstep(0.66, 0.88, h));
      c = mix(c, violeta, smoothstep(0.91, 1.0, h));
      return c;
    }

    void main() {
      float lado = min(uRes.x, uRes.y);
      vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / lado * 2.0;
      float r = length(p) + 0.0001;

      // Caleidoscopio: el ángulo se dobla en gajos y cada gajo es el espejo del vecino.
      float gajo = 2.0 * PI / LADOS;
      float ang = atan(p.y, p.x) + uRot;
      // Remolino: al cargar, el dibujo se tuerce en espiral (más en el centro que en la orilla).
      ang += uTorsion * exp(-r * 1.3);
      ang = abs(mod(ang, gajo) - 0.5 * gajo);

      // Espacio "logarítmico": avanzar en x es alejarse del centro, así que restarle el tiempo
      // hace que los fragmentos nazcan en el centro y salgan creciendo, sin fin.
      vec2 q = vec2(K * log(r) - uFlujo, ang * K);
      q.y += 0.18 * sin(q.x * 0.9 + uT * 0.07);

      vec2 id;
      vec2 centro;
      float borde = mosaico(q, id, centro);
      vec2 h = azar(id);

      // Segundo mosaico, más fino: son las grietas por donde cada fragmento se va a romper.
      vec2 id2;
      vec2 centro2;
      float borde2 = mosaico(q * FINO + 7.3, id2, centro2) / FINO;
      vec2 h2 = azar(id2 + 31.7);

      // Tamaño de un pixel en este espacio, para suavizar los bordes.
      float px = (2.0 / lado) * K / r;

      // Cerca del centro el cristal está casi entero (grietas finas); hacia afuera los fragmentos
      // se separan...
      float hueco = mix(0.012, 0.17, smoothstep(0.10, 1.55, r)) * (0.55 + 0.9 * h.x);
      // Al cargar, algunos fragmentos brincan (crecen y se encienden un instante), cada vez más,
      // y los huecos se van cerrando: cada vez hay más cristal.
      float brinca = step(1.0 - (0.18 + 0.55 * uDenso), fract(h.x * 7.31 + h.y * 3.17));
      float salto = uCarga * brinca * pow(max(0.0, sin(uT * 5.5 + h.y * 60.0)), 3.0);
      float tupido = uCarga * uDenso;
      hueco *= mix(1.0, 0.4, tupido) * (1.0 - 0.75 * salto);
      float pedazo = smoothstep(hueco - px, hueco + px, borde);

      // ...y cada uno, a su tiempo, se rompe en pedacitos: primero una grieta fina, luego se abre.
      float rotura = smoothstep(0.42, 1.25, r + (h.y - 0.5) * 0.45);
      float hueco2 = rotura * 0.062 * (0.5 + h2.x);
      float entero = smoothstep(hueco2 - px, hueco2 + px, borde2);
      pedazo *= mix(1.0, entero, smoothstep(0.0, 0.04, rotura));

      // Qué tan cerca queda la orilla del fragmento y la de la grieta; la grieta aparece poco a
      // poco, no de golpe.
      float orilla = borde - hueco;
      float orilla2 = borde2 - hueco2;
      float nace = smoothstep(0.0, 0.12, rotura);

      // Cada fragmento es una cara plana con su propia inclinación, y al romperse cada pedacito
      // toma la suya; una luz que gira despacio los va encendiendo y apagando.
      vec2 inclina = mix(h, h2, rotura * 0.75) * 2.0 - 1.0;
      vec3 normal = normalize(vec3(inclina, 0.85));
      float giro = uT * 0.21;
      vec3 luz = normalize(vec3(cos(giro), sin(giro), 0.7));
      // El degradado a lo largo de la cara es lo que la hace parecer vidrio y no papel.
      vec2 haciaCentro = mix(centro, centro2 * (FINO * 0.5), rotura);
      float cara = clamp(dot(normal, luz) - 0.30 * dot(haciaCentro, luz.xy), 0.0, 1.0);
      float guino = 0.5 + 0.5 * sin(uT * 0.7 + (h.y + h2.y * rotura) * 40.0);

      vec3 cristal = paleta(fract(h.x * 0.83 + h.y * 0.41 + h2.x * rotura * 0.35)) * (0.40 + 0.85 * cara);
      cristal *= mix(vec3(0.62, 0.78, 1.0), vec3(1.0), cara);                    // la sombra tira a azul
      cristal += vec3(0.72, 0.90, 1.0) * pow(cara, 8.0) * 0.42 * guino;          // destello
      // Canto: una línea fina y clara en la orilla, y un resplandor más ancho por el grosor.
      vec3 tinteCanto = mix(vec3(0.55, 0.88, 1.0), vec3(0.80, 0.66, 1.0), h.y);
      float linea = max(1.0 - smoothstep(0.0, 0.022 + px, orilla), nace * (1.0 - smoothstep(0.0, 0.016 + px, orilla2)));
      float halo = max(1.0 - smoothstep(0.0, 0.16, orilla), nace * (1.0 - smoothstep(0.0, 0.07, orilla2)));
      cristal += tinteCanto * linea * (0.30 + 0.35 * guino);
      cristal += vec3(0.30, 0.60, 1.0) * halo * 0.14;
      cristal += tinteCanto * salto * 0.55;

      // Lo que se ve entre los pedazos: azul profundo, con un resplandor en el centro.
      vec3 fondo = mix(vec3(0.0, 0.07, 0.24), vec3(0.0, 0.19, 0.48), smoothstep(1.7, 0.0, r));
      fondo += vec3(0.08, 0.28, 0.72) * exp(-r * 3.2) * 0.55;

      // Lejos del centro los pedazos se desvanecen.
      float lejos = smoothstep(2.4 + tupido, 0.85 + 0.9 * tupido, r);
      vec3 color = mix(fondo, cristal, pedazo * lejos);

      // En el mero centro los fragmentos son más chicos que un pixel: ahí va un núcleo de luz.
      vec3 nucleo = vec3(0.10, 0.40, 0.92);
      color = mix(nucleo, color, smoothstep(0.03, 0.17, r));

      // Es un fondo: va encima texto blanco, así que se le baja la luz y se topan los brillos.
      // Mientras carga se le permite brillar más.
      color *= 0.80 + 0.20 * uCarga;
      color = min(color, vec3(0.50, 0.74, 0.96) + 0.22 * uCarga);
      color += vec3(0.20, 0.50, 1.0) * tupido * 0.22 * exp(-pow((r - 0.8) * 2.0, 2.0));

      // Zaz: un fogonazo en el centro y una onda de luz que barre hacia afuera.
      if (uZaz < 1.0) {
        float queda = 1.0 - uZaz;
        float onda = exp(-pow((r - uZaz * 3.0) * 4.0, 2.0));
        color += vec3(0.75, 0.90, 1.0) * (onda * queda * 0.9 + queda * queda * queda * 0.6 * exp(-r * 1.2));
      }

      // Un poco más oscuro en las orillas, y un grano mínimo para que el degradado no haga bandas.
      color *= mix(0.72, 1.0, smoothstep(2.0, 0.5, r));
      color += (azar(gl_FragCoord.xy + fract(uT)).x - 0.5) / 255.0;

      gl_FragColor = vec4(color, 1.0);
    }
  `

  // No se dibujan más pixeles que estos: en una pantalla enorme o muy densa se baja la resolución.
  const MAX_PIXELES = 1_600_000
  // Cada cuánto vuelve a empezar el reloj del shader, para que los números no pierdan precisión
  // (en ese instante el dibujo da un salto: pasa una vez cada cuatro horas).
  const VUELTA_S = 4 * 3600
  // En pantallas de 120 Hz o más no hace falta dibujar cada cuadro: con esto queda en 60-80 por
  // segundo y la tarjeta gráfica trabaja la mitad.
  const MIN_ENTRE_CUADROS_MS = 12
  // Un cuadro que tarda más que esto cuenta como lento (menos de ~38 por segundo).
  const CUADRO_LENTO_MS = 26
  // En calma: qué tan rápido gira todo (radianes/s) y qué tan rápido salen los fragmentos.
  const GIRO_CALMA = 0.012
  const FLUJO_CALMA = 0.22
  // Al generar, todo gira un poco más: este extra (radianes/s) al empezar, más el segundo conforme
  // se alarga la espera. Va lento a propósito: un giro rápido marea.
  const GIRO_CARGA = 0.05
  const GIRO_CARGA_EXTRA = 0.07
  // Torsión de la espiral al generar (radianes en el centro) y qué tan aprisa se tuerce y se
  // destuerce (por segundo). Torcerla de golpe también se ve como un giro brusco.
  const TORSION_BASE = 0.8
  const TORSION_EXTRA = 0.5
  const TORSION_SUBE = 0.3
  const TORSION_BAJA = 0.2
  // Cuánto dura el destello de cuando llega la imagen.
  const ZAZ_MS = 1100

  onMount(() => {
    let gl = null
    let programa = null
    let uRes = null
    let uT = null
    let uRot = null
    let uFlujo = null
    let uCarga = null
    let uDenso = null
    let uTorsion = null
    let uZaz = null
    // Estado del remolino: se va acumulando cuadro a cuadro para que acelerar y frenar sea suave.
    let carga = 0
    let tCarga = 0
    let denso = 0
    let torsion = 0
    let rot = 30 * GIRO_CALMA
    let flujo = 30 * FLUJO_CALMA
    let cuadro = 0
    let escala = Math.min(window.devicePixelRatio || 1, 1.5)
    const inicio = performance.now()
    let anterior = 0
    let lentos = 0
    let medidos = 0
    let sumaMs = 0
    let medirDesde = 0
    let bajada = null // { escala, promedio } de antes de la última baja de resolución
    let adaptar = true
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)')

    function compilar(tipo, fuente) {
      const sombreador = gl.createShader(tipo)
      gl.shaderSource(sombreador, fuente)
      gl.compileShader(sombreador)
      if (!gl.getShaderParameter(sombreador, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sombreador) || 'el shader no compiló')
      }
      return sombreador
    }

    function preparar() {
      gl = lienzo.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false })
      if (!gl) return false
      // Sin decimales de alta precisión el dibujo sale roto: mejor el fondo de siempre.
      const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)
      if (!precision || precision.precision < 23) return false
      try {
        programa = gl.createProgram()
        gl.attachShader(programa, compilar(gl.VERTEX_SHADER, VERTICE))
        gl.attachShader(programa, compilar(gl.FRAGMENT_SHADER, FRAGMENTO))
        gl.linkProgram(programa)
        if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) {
          throw new Error(gl.getProgramInfoLog(programa) || 'el programa no enlazó')
        }
      } catch (err) {
        console.warn('Fondo de cristal desactivado:', err)
        return false
      }
      gl.useProgram(programa)
      // Un solo triángulo que cubre toda la pantalla.
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      const aPos = gl.getAttribLocation(programa, 'aPos')
      gl.enableVertexAttribArray(aPos)
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)
      uRes = gl.getUniformLocation(programa, 'uRes')
      uT = gl.getUniformLocation(programa, 'uT')
      uRot = gl.getUniformLocation(programa, 'uRot')
      uFlujo = gl.getUniformLocation(programa, 'uFlujo')
      uCarga = gl.getUniformLocation(programa, 'uCarga')
      uDenso = gl.getUniformLocation(programa, 'uDenso')
      uTorsion = gl.getUniformLocation(programa, 'uTorsion')
      uZaz = gl.getUniformLocation(programa, 'uZaz')
      return true
    }

    function ajustarTamano() {
      const ancho = lienzo.clientWidth
      const alto = lienzo.clientHeight
      const tope = Math.sqrt(MAX_PIXELES / Math.max(1, ancho * alto))
      const factor = Math.min(escala, tope)
      const w = Math.max(1, Math.round(ancho * factor))
      const h = Math.max(1, Math.round(alto * factor))
      if (lienzo.width !== w || lienzo.height !== h) {
        lienzo.width = w
        lienzo.height = h
        gl.viewport(0, 0, w, h)
      }
    }

    function dibujar(segundos) {
      ajustarTamano()
      gl.uniform2f(uRes, lienzo.width, lienzo.height)
      gl.uniform1f(uT, segundos % VUELTA_S)
      gl.uniform1f(uRot, rot)
      gl.uniform1f(uFlujo, flujo)
      gl.uniform1f(uCarga, carga)
      gl.uniform1f(uDenso, denso)
      gl.uniform1f(uTorsion, torsion)
      gl.uniform1f(uZaz, Math.min(2, (performance.now() - zazEn) / ZAZ_MS))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      listo = true
    }

    // Si el equipo no da el ancho, se baja la resolución un escalón: se nota menos que un fondo
    // a tirones. Si bajar no ayudó (el navegador está limitando los cuadros, p. ej. por ahorro
    // de batería), se regresa a la resolución anterior y ya no se toca.
    function medir(ms) {
      medidos++
      sumaMs += ms
      if (ms > CUADRO_LENTO_MS) lentos++
      if (medidos < 90) return
      const promedio = sumaMs / medidos
      const vaLento = lentos > 45
      medidos = 0
      lentos = 0
      sumaMs = 0
      if (bajada && promedio > bajada.promedio * 0.9) {
        escala = bajada.escala
        adaptar = false
      } else if (vaLento && escala > 0.5) {
        bajada = { escala, promedio }
        escala = Math.max(0.5, escala * 0.8)
      } else {
        adaptar = false
      }
    }

    function animar(ahora) {
      cuadro = requestAnimationFrame(animar)
      if (anterior && ahora - anterior < MIN_ENTRE_CUADROS_MS) return
      // Los primeros cuadros (la página apenas carga) no cuentan.
      if (adaptar && anterior && ahora > medirDesde) medir(ahora - anterior)
      avanzar(anterior ? Math.min(0.1, (ahora - anterior) / 1000) : 0)
      anterior = ahora
      dibujar((ahora - inicio) / 1000 + 30)
    }

    // Mueve el remolino dt segundos. En calma los fragmentos salen despacio; al cargar, la carga
    // sube poco a poco, el giro se acelera y el flujo se invierte: los cristales caen al centro.
    function avanzar(dt) {
      carga += ((cargando ? 1 : 0) - carga) * (1 - Math.exp(-dt * (cargando ? 1.6 : 2.5)))
      if (cargando) tCarga += dt
      else if (carga < 0.01) tCarga = 0
      denso = 1 - Math.exp(-tCarga / 7)
      const metaTorsion = cargando ? TORSION_BASE + TORSION_EXTRA * denso : 0
      torsion += (metaTorsion - torsion) * (1 - Math.exp(-dt * (cargando ? TORSION_SUBE : TORSION_BAJA)))
      rot = (rot + dt * (GIRO_CALMA + carga * (GIRO_CARGA + GIRO_CARGA_EXTRA * denso))) % (2 * Math.PI)
      flujo += dt * (FLUJO_CALMA - carga * (0.40 + 0.22 * denso))
      if (Math.abs(flujo) > 3000) flujo = 0
    }

    // Un cuadro quieto (para "reducir movimiento" o para capturas).
    function dibujarFijo() {
      const t = tiempoFijo ?? 42
      rot = t * GIRO_CALMA
      flujo = t * FLUJO_CALMA
      carga = tiempoFijo !== null && cargando ? 1 : 0
      denso = carga * 0.7
      torsion = carga * (TORSION_BASE + TORSION_EXTRA * denso)
      dibujar(t)
    }

    const fijo = () => tiempoFijo !== null || quieto.matches

    function arrancar() {
      cancelAnimationFrame(cuadro)
      cuadro = 0
      anterior = 0
      medidos = 0
      lentos = 0
      sumaMs = 0
      medirDesde = performance.now() + 2500
      activo = false
      if (!gl || gl.isContextLost()) return
      if (fijo()) {
        dibujarFijo()
      } else if (!document.hidden) {
        activo = true
        cuadro = requestAnimationFrame(animar)
      }
    }

    // Con la pestaña oculta no se dibuja nada.
    function alCambiarVisibilidad() {
      if (document.hidden) {
        cancelAnimationFrame(cuadro)
        cuadro = 0
      } else {
        arrancar()
      }
    }

    function alCambiarTamano() {
      if (gl && !gl.isContextLost() && fijo()) dibujarFijo()
    }

    function alPerderContexto(evento) {
      evento.preventDefault()
      cancelAnimationFrame(cuadro)
      cuadro = 0
    }

    function alRecuperarContexto() {
      if (preparar()) arrancar()
    }

    lienzo.addEventListener('webglcontextlost', alPerderContexto)
    lienzo.addEventListener('webglcontextrestored', alRecuperarContexto)
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    window.addEventListener('resize', alCambiarTamano)
    quieto.addEventListener('change', arrancar)

    if (preparar()) arrancar()

    return () => {
      cancelAnimationFrame(cuadro)
      lienzo?.removeEventListener('webglcontextlost', alPerderContexto)
      lienzo?.removeEventListener('webglcontextrestored', alRecuperarContexto)
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      window.removeEventListener('resize', alCambiarTamano)
      quieto.removeEventListener('change', arrancar)
    }
  })
</script>

<canvas bind:this={lienzo} class:listo aria-hidden="true"></canvas>

<style>
  canvas {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    /* lvh: en teléfono no cambia de tamaño cuando se esconde la barra del navegador. */
    height: 100vh;
    height: 100lvh;
    z-index: -1;
    pointer-events: none;
    display: block;
    /* Entra con un fundido sobre el fondo de siempre; si no hay WebGL, nunca aparece. */
    opacity: 0;
    transition: opacity 1.2s ease;
  }

  canvas.listo {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    canvas {
      transition: none;
    }
  }
</style>
